# 灵元本机分析 · 描述统计
# 首行作为列名。将数值与文本分开计数，不把无法转换的内容当成零。
import pandas as pd
import numpy as np

table = pd.read_csv(files[0], dtype=str, keep_default_na=False, skip_blank_lines=False)
statistics = []
focus = params.get("y", "")
chart = None
for field in table.columns:
    raw = table[field].str.strip()
    observed = pd.to_numeric(raw, errors="coerce").replace([np.inf, -np.inf], np.nan).dropna()
    n = len(observed)
    empty = int((raw == "").sum())
    statistics.append({
        "字段": field,
        "空白": empty,
        "有效数值": n,
        "其余文本": len(raw) - empty - n,
        "均值": observed.mean() if n else None,
        "中位数": observed.median() if n else None,
        "样本标准差": observed.std(ddof=1) if n > 1 else None,
    })
    if n and (field == focus or (not focus and chart is None)):
        chart = observed.rename(field)

summary = pd.DataFrame(statistics)
display(summary, title="逐列描述统计")
if chart is not None:
    plot(chart, kind="histogram", title=chart.name + " · 有效数值分布", bins=10)
if summary["空白"].sum() or chart is None:
    plot(summary, x="字段", y=["空白", "有效数值", "其余文本"], kind="bar", title="字段完整性")
print("数据行数", len(table), "字段数", len(table.columns))
print("仅对可转换的有限数值汇总。编号和分类编码即使为数字，也不宜解释为连续量。")
