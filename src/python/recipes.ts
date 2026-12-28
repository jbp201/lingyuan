import type { Dataset } from './data'

export const samples = {
  summary: { name: '数据体检', note: '检查缺失、重复和描述统计' },
  trend: { name: '分组趋势', note: '按条件汇总均值，绘制多组折线图' },
  relation: { name: '相关与拟合', note: '比较 Pearson 相关、秩相关和线性拟合' },
  compare: { name: '两组差异', note: '独立样本的双侧均值差置换检验' },
  distribution: { name: '分布与异常值', note: '直方图、四分位距和潜在离群点' },
  clean: { name: '清洗与导出', note: '剔除空行与重复项，输出可复用的 CSV' },
}
export type Recipe = keyof typeof samples
export const demoScript = `# 示例数据 · 比较 12 周内两组观测值的变化
# df 是左侧主表。工作室已预载 pd、np、plot 和 display。
print(f"共 {len(df)} 条记录，{df['组别'].nunique()} 个组别")

trend = df.pivot_table(
    index="周次", columns="组别",
    values="观测值", aggfunc="mean"
)
plot(trend, title="两组观测趋势", kind="line")

# 按组汇总，每组一行
summary = df.groupby("组别")["观测值"].agg(
    样本量="count", 均值="mean", 标准差="std", 最大值="max"
)
display(summary.round(2), title="观测值汇总")

# 写入 output 目录的文件可在结果面板保存
trend.to_csv("output/趋势明细.csv", encoding="utf-8-sig")
`
const preamble = '# df 是所选主表。pd、np 分别指 pandas 和 NumPy。\n'
export function script(kind: Recipe, x: string, y: string, group: string) {
  const column = (key: string) => JSON.stringify(key)
  const xy = `x, y = ${column(x)}, ${column(y)}\n`
  switch (kind) {
    case 'summary':
      return (
        preamble +
        `print(f"记录 {len(df):,} 行，共 {df.shape[1]} 个字段")
print(f"完全重复的行数 {df.duplicated().sum():,}")

audit = pd.DataFrame({
    "字段类型": df.dtypes.astype(str),
    "非空数": df.count(),
    "缺失数": df.isna().sum(),
    "唯一值": df.nunique(),
})
display(audit, title="字段检查")
numbers = df.select_dtypes(include="number")
if not numbers.empty:
    display(numbers.describe().T.round(4), title="数值摘要")
`
      )
    case 'trend':
      return (
        preamble +
        xy +
        (group
          ? `group = ${column(group)}
trend = df.pivot_table(index=x, columns=group, values=y, aggfunc="mean")
`
          : `trend = df.groupby(x)[y].mean().to_frame()
`) +
        `print("按横轴汇总有效观测，缺失值不参与均值计算")
display(trend.round(4), title="分组均值")
plot(trend, title=f"{y} 随 {x} 的变化", kind="line")
`
      )
    case 'relation':
      return (
        preamble +
        xy +
        `pair = df[[x, y]].replace([np.inf, -np.inf], np.nan).dropna()
if len(pair) < 3 or (pair.nunique() < 2).any():
    raise ValueError("需要至少 3 对有效样本，两个变量都要有变化")
X, Y = pair[x].to_numpy(), pair[y].to_numpy()
slope, intercept = np.polyfit(X, Y, deg=1)
prediction = X * slope + intercept
r2 = 1 - np.sum((Y - prediction)**2) / np.sum((Y - Y.mean())**2)

print(f"有效样本 {len(pair)}，排除 {len(df)-len(pair)} 行")
print(f"线性拟合  y = {slope:.5g} x {intercept:+.5g}")
print(f"R² = {r2:.4f}")
print(f"Pearson r = {pair[x].corr(pair[y]):.4f}")
print(f"Spearman ρ = {pair[x].rank().corr(pair[y].rank()):.4f}")
plot(pair, x=x, y=y, kind="scatter", title=f"{x} 与 {y}")
print("相关性描述共同变化，不能单独支持因果推断。")
`
      )
    case 'compare':
      return (
        preamble +
        `# 仅用于可交换的独立样本。配对或重复测量数据需要其他检验。
group, value = ${column(group)}, ${column(y)}
clean = df[[group, value]].replace([np.inf,-np.inf],np.nan).dropna()
groups = list(clean.groupby(group)[value])
if len(groups) != 2 or min(len(v) for _, v in groups) < 2:
    raise ValueError("需要两个独立组，每组至少两个有效观测值")
(a, A), (b, B) = groups
observed = A.mean() - B.mean()
pooled = np.r_[A, B]
rng = np.random.default_rng(int(params.get("seed", 42)))
times = int(params.get("iterations", 5000))
if not 100 <= times <= 100000:
    raise ValueError("iterations 需要介于 100 和 100000 之间")
extreme = 0
for _ in range(times):
    sample = rng.permutation(pooled)
    delta = sample[:len(A)].mean() - sample[len(A):].mean()
    extreme += abs(delta) >= abs(observed)
p = (extreme + 1) / (times + 1)
print(f"{a} 减 {b} 的均值差 {observed:.5g}")
print(f"双侧置换 p ≈ {p:.5g}，随机置换 {times} 次")
print(f"排除缺失与非有限值 {len(df)-len(clean)} 行")
result = clean.groupby(group)[value].agg(["count","mean","std"])
display(result.round(4), title="独立组描述统计")
plot(result, y="mean", kind="bar", title="两组均值")
`
      )
    case 'distribution':
      return (
        preamble +
        `field = ${column(y)}
values = df[field].replace([np.inf,-np.inf],np.nan).dropna()
if values.empty:
    raise ValueError("没有有效样本")
q1, q3 = values.quantile([0.25, 0.75])
iqr = q3 - q1
low, high = q1 - 1.5 * iqr, q3 + 1.5 * iqr
outside = values[(values < low) | (values > high)]
print(f"下界 {low:.5g}，上界 {high:.5g}")
print(f"潜在离群点 {len(outside)} 个，请结合研究背景判断。")
plot(values, kind="histogram", bins=int(params.get("bins", 12)), title=field + " 分布")
if len(outside):
    display(df.loc[outside.index], title="需复核的原始行")
`
      )
    case 'clean':
      return (
        preamble +
        `cleaned = df.copy()
for key in cleaned.select_dtypes(include=["str", "object"]):
    cleaned[key] = cleaned[key].str.strip().replace("", pd.NA)
cleaned = cleaned.dropna(how="all").drop_duplicates()
print(f"清洗前 {len(df)} 行，清洗后 {len(cleaned)} 行")
print(f"保留缺失单元格 {cleaned.isna().sum().sum()} 个")
display(cleaned.head(20), title="清洗预览")
cleaned.to_csv("output/清洗数据.csv", index=False, encoding="utf-8-sig")
`
      )
  }
}
export function defaults(data: Dataset) {
  const { columns, numeric } = data
  const y = numeric.find((col) => col === '观测值') ?? numeric.at(-1) ?? columns[0]
  const x = numeric.find((col) => col !== y) ?? columns.find((col) => col !== y) ?? columns[0]
  const group = columns.find((col) => col !== x && col !== y && !numeric.includes(col)) ?? ''
  return { x, y, group }
}

export function parameters(kind: Recipe) {
  if (kind === 'compare') return '{\n  "seed": 42,\n  "iterations": 5000\n}'
  if (kind === 'distribution') return '{\n  "bins": 12\n}'
  return '{}'
}
