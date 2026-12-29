# The existing studio kernel runs this fixed file once, in a fresh WebAssembly
# worker. Approved source and data are JSON values, never launcher source.
def _run_project():
    import importlib
    import json
    import sys
    import traceback
    import types
    from pathlib import Path, PurePosixPath

    spec = json.loads(params.pop('project_snapshot'))
    root = Path.cwd()
    sources = {}
    data = []

    def local(name):
        path = PurePosixPath(name)
        if (not path.parts or path.is_absolute() or str(path) != name or '\\' in name
                or '..' in path.parts or path.parts[0].lower() == 'output'):
            raise ValueError('临时项目路径无效')
        target = root / path
        if not target.resolve().is_relative_to(root):
            raise ValueError('临时文件不属于本项目')
        return target

    for item in spec['files']:
        name = item['path']
        target = local(name)
        suffix = target.suffix.lower()
        if suffix not in ('.py', '.csv', '.tsv', '.json'):
            raise ValueError('不支持此文件类型')
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('x', encoding='utf-8', newline='') as out:
            out.write(item['text'])
        if suffix == '.py':
            sources[str(target)] = item
        else:
            data.append(Path(name))

    entry = str(local(spec['entry']))
    code = sources[entry]['text']
    package = spec['packageName']
    sys.path[:0] = [str(local(name) if name else root) for name in spec['roots']]
    sys.dont_write_bytecode = True
    sys.argv = [entry, *spec['args']]
    importlib.invalidate_caches()
    main = types.ModuleType('__main__')
    main.__dict__.update(__package__=package or None, __file__=entry,
                         np=np, pd=pd, display=display, plot=plot, params={}, files=data)
    sys.modules['__main__'] = main

    try:
        program = compile(code, entry, 'exec', dont_inherit=True)
        if package:
            init = importlib.import_module(package)
            if getattr(init, '__file__', None) != str(Path(entry).parent / '__init__.py'):
                raise ImportError('入口包名与内置模块或其他目录冲突，请核对包名。')
        exec(program, main.__dict__)
    except BaseException as error:
        if isinstance(error, SystemExit) and error.code in (None, 0):
            return
        frames = []
        for frame in traceback.extract_tb(error.__traceback__):
            source = sources.get(frame.filename)
            if source:
                frames.append(f"{source['path']} · 第 {frame.lineno} 行\n    {(frame.line or '')[:240]}")
        if isinstance(error, SyntaxError) and error.filename in sources:
            source = sources[error.filename]
            frames.append(f"{source['path']} · 第 {error.lineno} 行\n    {(error.text or '').strip()[:240]}")
        hint = ''
        if isinstance(error, ModuleNotFoundError):
            hint = '\n请核对包名、大小写、__init__.py 和手选模块。运行器只使用内置包与这次选择的副本。'
        elif isinstance(error, ImportError) and 'relative import' in str(error):
            hint = '\n包内相对导入需核对目录层级和 __init__.py。普通脚本可以直接 import 同目录模块。'
        elif isinstance(error, FileNotFoundError):
            hint = '\n当前工作目录为临时项目根目录，请检查数据是否勾选、相对路径和大小写。'
        details = '\n'.join(frames[-6:] + [type(error).__name__ + ': ' + str(error)[:1400]])
        raise RuntimeError('【项目错误】\n' + details + hint) from None


_run_project()
