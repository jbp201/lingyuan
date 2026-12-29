# Pearson χ² 的右尾概率为 Q(df / 2, χ² / 2)。
# 自由度是正整数，以 erfc 或指数函数为起点，用上不完全 Gamma 递推。
def _chi_tail(statistic, df):
    if df < 1 or statistic < 0 or not math.isfinite(statistic):
        raise ValueError("卡方统计量或自由度无效。")
    if statistic == 0:
        return 1.
    x = statistic / 2.
    start = .5 if df % 2 else 1.
    base = math.erfc(math.sqrt(x)) if df % 2 else math.exp(-x)
    # 各项在对数域求值，以免起始项下溢时丢失后续仍可表示的项。
    terms = (math.exp(a * math.log(x) - x - math.lgamma(a + 1.))
             for a in (start + i for i in range((df - 1) // 2)))
    return min(1., max(0., base + math.fsum(terms)))


def _cross_table(row_labels, col_labels, matrix, totals=False):
    # 添加短标签，避免类别恰好等于合计或其他标题时覆盖列。
    columns = {"行类别": [f"R{i + 1} · {v}" for i, v in enumerate(row_labels)]}
    for j, name in enumerate(col_labels):
        columns[f"C{j + 1} · {name}"] = matrix[:, j].tolist()
    if totals:
        columns["行合计"] = matrix.sum(axis=1).tolist()
        for key, col in columns.items():
            col.append("列合计" if key == "行类别" else sum(col))
    return pd.DataFrame(columns)


def analyze(data, cfg):
    x, y = cfg["x"], cfg["y"]
    markers = _survey_columns(data, cfg, [x, y])
    variables = [data[name].str.strip() for name in [x, y]]
    missing = np.column_stack([col.isin(markers).to_numpy(dtype=bool) for col in variables])
    keep, excluded, counts, audit = _survey_audit(
        data, cfg, ["行变量", "列变量"], {"分类缺失": missing})
    ids, categories = [], []
    for values in variables:
        code, labels = pd.factorize(values[keep], sort=False)
        if len(labels) > 12 or any(len(name) > 60 for name in labels):
            raise ValueError("每个变量最多 12 类，每个类别最多 60 字。请检查是否误选编号或开放题。")
        categories.append(labels.tolist())
        ids.append(code)
    rows, cols = categories
    n = int(keep.sum())
    r, c = len(rows), len(cols)
    testable = min(r, c) >= 2
    df = (r - 1) * (c - 1) if testable else None
    statistic = effect = p = minimum = sparse = None
    tiny = False
    findings = []
    if n:
        observed = np.zeros((r, c), dtype=np.int64)
        np.add.at(observed, (ids[0], ids[1]), 1)
        row_n = observed.sum(axis=1)
        col_n = observed.sum(axis=0)
        expected = np.outer(row_n, col_n) / n
        row_percent = observed * 100. / row_n[:, None]
        contributions = (observed - expected) ** 2 / expected
        minimum = float(expected.min())
        sparse = int((expected < 5).sum())
        if testable:
            statistic = float(contributions.sum())
            effect = math.sqrt(statistic / (n * min(r - 1, c - 1)))
            if sparse == 0:
                p = _chi_tail(statistic, df)
                # 数值极端时明确仅报告上界，避免把浮点下溢报告成概率为零。
                if p == 0.:
                    p, tiny = None, True
            p_text = ("不报告近似 p 值" if sparse else
                      "p < 0.0001" if tiny or p < .0001 else f"p = {p:.5g}")
            findings.append(f"Pearson χ²({df}) = {statistic:.5g}，{p_text}。Cramér V = {effect:.5g}。")
            findings.append(f"最小预期频数 {minimum:.5g}，{sparse} / {r * c} 格低于 5。")
            if sparse:
                findings.append("预期频数偏小，卡方近似可能不可靠。保留描述性结果，可另行评估精确检验或按设计模拟。")
        else:
            findings.append("至少一个变量只有一个有效类别，无法检验独立性或计算 Cramér V。仅列频数和比例。")
        _table(pd.DataFrame([{
            "有效答卷": n, "行类别数": r, "列类别数": c, "Pearson χ²": statistic, "自由度": df,
            "右尾 p": "< 0.0001" if tiny else p, "Cramér V": effect,
            "最小预期频数": minimum, "预期小于 5 的格数": sparse,
        }]), "交叉表概览")
        _table(_cross_table(rows, cols, observed, True), "观察频数")
        _table(_cross_table(rows, cols, row_percent), "行百分比（%）")
        if testable:
            _table(_cross_table(rows, cols, expected), "独立假设下的预期频数")
            detail = []
            for i, row in enumerate(rows):
                for j, column in enumerate(cols):
                    detail.append({
                        "行类别": row, "列类别": column,
                        "观察频数": int(observed[i, j]), "预期频数": expected[i, j],
                        "行百分比（%）": row_percent[i, j],
                        "列百分比（%）": observed[i, j] * 100. / col_n[j],
                        "卡方贡献": contributions[i, j],
                    })
            _table(pd.DataFrame(detail), "单元格核对")
        if c <= 6:
            chart = _cross_table(rows, cols, row_percent)
            _chart(chart, kind="bar", x="行类别", y=list(chart.columns[1:]),
                   title="各行类别的构成", axis="行百分比（%）")
    else:
        findings.append("没有两列均有效的答卷。请核对分类字段和缺失值标记，本次只列排除记录。")
    if audit is not None:
        _table(audit, "排除明细")
    rules = _survey_rules(cfg, n) + [
        "按两列都有记录的完整答卷计数。保留大小写与前导零，类别按第一次出现的顺序排列。每人只进入一个单元格。",
        "独立假设下，预期频数为行合计乘列合计再除以有效答卷数。Pearson χ² 为各格观察与预期之差的平方除以预期后求和。",
        "自由度为（行类别数 − 1）×（列类别数 − 1）。不作连续性校正。仅在所有预期频数至少为 5 时报告渐近右尾 p 值。",
        "Cramér V = √[χ² / (有效答卷数 × min(行类别数 − 1, 列类别数 − 1))]。未做小样本偏差校正。",
    ]
    limitations = [
        "需要独立观察，分类互斥。须核对抽样是否支持总体推断，班级聚类、重复测量、多选题、结构性零和加权数据需另选方法。",
        "Cramér V 描述关联程度，不提供方向。关联不能单独说明因果，p 值也不能代替关联大小。",
        "缺失的答卷可能与纳入者不同。小样本或类别过多会影响近似推断与 V 的稳定性。",
    ]
    note = ("每一行单独作为分母。各柱表示该行下各列类别的百分比，阅读时请结合行合计。"
            if n and c <= 6 else "列类别超过 6 个，完整构成请看行百分比表。" if n else "无完整答卷，未绘图。")
    return dict(
        kind="crosstab", method="问卷分类交叉表", variable=x + " × " + y,
        direction=f"行 · {x}，列 · {y}", used=n, excluded=excluded, findings=findings,
        assumptions=rules, limitations=limitations, chartNote=note,
        measures={"chi2": statistic, "df": df, "p": p, "tinyP": int(tiny),
                  "cramersV": effect, "minExpected": minimum, "sparse": sparse,
                  "rowLevels": r, "columnLevels": c, **counts})
