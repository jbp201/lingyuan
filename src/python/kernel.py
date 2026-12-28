def _make_studio():
    import ast
    import inspect
    import json
    import linecache
    import math
    import sys
    import time
    import traceback
    import types
    from pathlib import Path

    np = pd = None
    if not _standard_only:
        import numpy as np
        import pandas as pd

    def cell(value):
        if isinstance(value, (bool, np.bool_)):
            return bool(value)
        if value is None or value is pd.NA or value is pd.NaT:
            return None
        if isinstance(value, (int, np.integer)):
            return int(value) if abs(int(value)) <= 2**53-1 else str(value)
        if isinstance(value, (float, np.floating)):
            return float(value) if math.isfinite(float(value)) else None
        return str(value)[:320]

    def frame(data):
        if isinstance(data, pd.DataFrame):
            return data
        if isinstance(data, pd.Series):
            return data.to_frame()
        if isinstance(data, dict) and all(np.isscalar(v) for v in data.values()):
            return pd.DataFrame([data])
        return pd.DataFrame(data)

    def short(value):
        if pd is not None and isinstance(value, pd.DataFrame):
            return f'{value.shape[0]:,} 行 × {value.shape[1]} 列'
        if pd is not None and isinstance(value, pd.Series):
            return f'{len(value):,} 项 · {value.dtype}'
        if np is not None and isinstance(value, np.ndarray):
            return f'{value.shape} · {value.dtype}'
        if isinstance(value, (tuple, dict, set, list)):
            return str(len(value)) + ' 项'
        return str(value)[:110]

    async def execute(source, names_json, params_json, filename, line_offset):
        names = json.loads(names_json)
        params = json.loads(params_json)
        views = []
        files = [Path('data') / item for item in names]
        error = None
        table_number = 0

        def display(data, title='结果表'):
            nonlocal table_number
            if len(views) >= 12:
                raise ValueError('一次最多展示 12 张图表，请减少 display 或 plot 的调用。')
            data = frame(data)
            indexed = not isinstance(data.index, pd.RangeIndex) or data.index.name is not None
            preview = data.iloc[:120, :24].copy()
            if indexed:
                preview = preview.reset_index(allow_duplicates=True)
            columns = [str(col)[:70] for col in preview.columns]
            rows = [[cell(x) for x in row] for row in preview.itertuples(index=False, name=None)]
            view = dict(type='table', title=str(title)[:100], columns=columns, rows=rows, total=len(data))
            table_number += 1
            if data.size <= 250000 and data.memory_usage(deep=True).sum() < 5000000:
                path = Path('output') / f'结果_{table_number}.csv'
                if not path.exists():
                    data.to_csv(path, index=indexed, encoding='utf-8-sig')
                    view['file'] = path.name
            views.append(view)

        def plot(data, x=None, y=None, kind='line', title='数据图', bins=10, guide=None, axis=None):
            if len(views) >= 12:
                raise ValueError('一次最多展示 12 张图表。')
            if kind not in {'line', 'bar', 'scatter', 'histogram', 'paired', 'dots'}:
                raise ValueError('kind 应为 line、bar、scatter、histogram、paired 或 dots。')
            data = frame(data)
            if data.empty:
                raise ValueError('请先提供非空数据。')
            if y is None:
                keys = [c for c in data.select_dtypes(include='number').columns if c != x][:6]
            else:
                keys = list(y) if isinstance(y, (list, tuple)) else [y]
            if not 1 <= len(keys) <= 6:
                raise ValueError('请为 y 指定 1 到 6 个数值列。')
            if kind in {'paired', 'dots'} and (len(keys) != 2 or len(data) > 250):
                raise ValueError('双列点图需要两列，每列最多 250 条。')
            if guide is not None:
                guide = list(map(float, guide))
                if kind != 'scatter' or len(guide) != 2 or not all(math.isfinite(v) for v in guide):
                    raise ValueError('散点参考线需设置为 (截距, 斜率)。')
            if kind == 'histogram':
                values = pd.to_numeric(data[keys[0]], errors='coerce').dropna().to_numpy(dtype=float)
                values = values[np.isfinite(values)]
                if not len(values):
                    raise ValueError('没有可绘制的数值。')
                counts, edges = np.histogram(values, bins=max(2, min(60, int(bins))))
                labels = [f'{a:.4g}–{b:.4g}' for a,b in zip(edges[:-1], edges[1:])]
                series = [dict(name='频数', values=counts.tolist())]
                xtitle, ytitle = str(keys[0]), '频数'
            else:
                if len(data) > (100 if kind == 'bar' else 2000):
                    raise ValueError('柱状图最多 100 组，折线图和散点图最多 2,000 个点。请先分组或抽样。')
                xs = data.index if x is None else data[x]
                labels = []
                for value in xs:
                    number = cell(value)
                    if kind == 'scatter' and type(number) not in (int, float):
                        raise ValueError('散点图横轴需要数值，且不能包含缺失项。')
                    labels.append(number if type(number) in (int, float) else str(value)[:70])
                series = []
                for key in keys:
                    values = pd.to_numeric(data[key], errors='coerce').to_numpy(dtype=float, na_value=np.nan)
                    series.append(dict(name=str(key)[:70], values=[cell(n) for n in values]))
                if not any(v is not None for item in series for v in item['values']):
                    raise ValueError('未找到有效数值，请检查 y 列。')
                xtitle = str(x) if x is not None else str(data.index.name or '序号')
                ytitle = str(keys[0]) if len(keys) == 1 else '数值'
            views.append(dict(type='figure', kind=kind, title=str(title)[:100], xTitle=xtitle[:70],
                              yTitle=str(axis or ytitle)[:70], labels=labels, series=series, guide=guide))

        env = dict(__name__='__main__', __file__=filename, files=files, params=params)
        if not _standard_only:
            env.update(np=np, pd=pd, display=display, plot=plot)
        source = '\n' * line_offset + source
        linecache.cache[filename] = (len(source), time.time(), source.splitlines(True), filename)
        try:
            if files:
                env['df'] = pd.read_csv(files[0])
            tree = ast.parse(source, filename)
            last = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last = ast.Expression(tree.body.pop().value)
            for part, mode in ((tree, 'exec'), (last, 'eval')):
                if part is None:
                    continue
                result = eval(compile(part, filename, mode, flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT), env)
                if inspect.isawaitable(result):
                    result = await result
                if last and mode == 'eval' and result is not None:
                    if pd is not None and isinstance(result, (pd.DataFrame, pd.Series)):
                        display(result)
                    else:
                        print(repr(result)[:16000])
        except BaseException as exc:
            own = [item for item in traceback.extract_tb(exc.__traceback__) if item.filename == filename]
            line = getattr(exc, 'lineno', None) if isinstance(exc, SyntaxError) else (own[-1].lineno if own else None)
            details = ''.join(traceback.format_list(own[-8:]) + traceback.format_exception_only(type(exc), exc))
            error = dict(message=details[-4500:], line=line)
        finally:
            linecache.cache.pop(filename, None)
            sys.stdout.flush()
            sys.stderr.flush()

        variables = []
        for key, value in list(env.items()):
            if key.startswith('_') or key in {'params','files'} or isinstance(value, types.ModuleType) or callable(value):
                continue
            try:
                variables.append(dict(name=key[:60], type=type(value).__name__[:40], value=short(value)))
            except Exception:
                continue
            if len(variables) >= 60:
                break
        return json.dumps(dict(output=views, variables=variables, error=error), allow_nan=False, ensure_ascii=False)
    return execute

_make_studio()
