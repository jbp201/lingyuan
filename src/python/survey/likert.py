# 使用题目规定的理论上下限。反向题只由使用者指定，不按相关系数猜测。
def _question_names(value):
    names = json.loads(value) if isinstance(value, str) else value
    if not isinstance(names, list) or not all(isinstance(v, str) for v in names):
        raise ValueError("请按 JSON 文本数组提供题项名称。")
    return names


def _spread(values):
    # 整数分值用 n × Σx² − (Σx)² 精确累加，等于样本方差乘 n(n−1)。
    # 先转为 Python 整数再乘 n，避免浮点舍入把零相关显示为负数。
    vector = values.astype(np.int64, copy=False)
    return len(vector) * int((vector * vector).sum()) - int(vector.sum()) ** 2


def _alpha(k, component_spread, total_spread):
    if k < 2 or total_spread <= 0:
        return None
    # 未标准化的 Cronbach α。保留负值，不按阈值打分。
    return k * (total_spread - component_spread) / ((k - 1) * total_spread)


def _item_rest(item, rest, item_spread, rest_spread):
    # 与剔除该题后的总分算 Pearson 相关，避免部分与整体重叠。
    if not item_spread or not rest_spread:
        return None
    joint = int(np.multiply(item, rest, dtype=np.int64).sum())
    cross = len(item) * joint - int(item.sum(dtype=np.int64)) * int(rest.sum(dtype=np.int64))
    value = cross / math.sqrt(item_spread * rest_spread)
    return min(1., max(-1., value))


def _survey_stats(raw, scored, columns, reverse, labels, low, high, problems):
    n, k = scored.shape
    total = scored.sum(axis=1, dtype=np.int64)
    spreads = [_spread(scored[:, i]) for i in range(k)]
    spread_sum = sum(spreads)
    total_spread = _spread(total)
    denominator = n * (n - 1)
    total_variance = total_spread / denominator if denominator else 0.
    coefficient = _alpha(k, spread_sum, total_spread)
    diagnostics, original, corrected = [], [], []
    for j, name in enumerate(columns):
        values = scored[:, j]
        rest = total - values
        other_spread = _spread(rest)
        # 删题诊断固定完整样本，不把删题后才完整的答卷补入。
        drop = _alpha(k - 1, spread_sum - spreads[j], other_spread)
        correlation = _item_rest(values, rest, spreads[j], other_spread)
        tag = {"题号": labels[j], "字段": name, "方向": "反向" if name in reverse else "正向"}
        diagnostics.append({
            **tag, "计分均值": float(values.mean()) if n else None,
            "样本标准差": math.sqrt(spreads[j] / denominator) if denominator else None,
            "修正项总相关": correlation, "删题后 α": drop,
            **{reason + "行数": int(mask[:, j].sum()) for reason, mask in problems.items()}
        })
        for dst, src in [(original, raw), (corrected, scored)]:
            counts = np.bincount(src[:, j] - low, minlength=high - low + 1)
            dst.append({**tag, **{f"{low + i} 分": int(c) for i, c in enumerate(counts)}, "合计": n})
    return total, coefficient, diagnostics, original, corrected, total_variance


def analyze(data, cfg):
    import re
    columns, reverse = _question_names(cfg["items"]), _question_names(cfg["reverse"])
    k = len(columns)
    if not 2 <= k <= 80:
        raise ValueError("一个量表需选择 2 至 80 题。")
    if len(set(reverse)) != len(reverse) or not set(reverse).issubset(columns):
        raise ValueError("反向题必须属于已选题目，且不能重复。")
    low, high = cfg["low"], cfg["high"]
    if (type(low) is not int or type(high) is not int or low < -9999 or high > 9999
            or not 1 <= high - low <= 10):
        raise ValueError("请使用 2 至 11 个连续整数等级，上下限应在 −9999 到 9999 之间。")
    markers = _survey_columns(data, cfg, columns)
    integer = r"[+-]?[0-9]+(?:\.0+)?"
    if any(re.fullmatch(integer, m) and low <= float(m) <= high for m in markers):
        raise ValueError("缺失标记与有效分值重叠，请先核对。")

    # 按原始作答检查，再在完整答卷的副本上反向计分。
    raw = np.empty((len(data), k), dtype=float)
    empty, invalid, outside = [np.zeros_like(raw, dtype=bool) for _ in range(3)]
    for j, name in enumerate(columns):
        values = data[name].str.strip()
        missing = values.isin(markers).to_numpy(dtype=bool)
        formatted = values.str.fullmatch(integer, na=False).to_numpy(dtype=bool)
        number = pd.to_numeric(values.where(formatted, "0"), errors="coerce").to_numpy(dtype=float, na_value=np.nan)
        raw[:, j] = number
        empty[:, j] = missing
        invalid[:, j] = ~missing & ~formatted
        outside[:, j] = ~missing & formatted & ((number < low) | (number > high) | ~np.isfinite(number))

    labels = [f"Q{i + 1}" for i in range(k)]
    problems = {"缺失": empty, "越界": outside, "格式无效或非整数": invalid}
    keep, excluded, counts, audit = _survey_audit(data, cfg, labels, problems)
    raw = raw[keep].astype(np.intp)
    n = len(raw)
    scored = raw.copy()
    for j, name in enumerate(columns):
        if name in reverse:
            scored[:, j] = low + high - scored[:, j]
    total, coefficient, diagnostics, original, corrected, variance = _survey_stats(
        raw, scored, columns, reverse, labels, low, high, problems)
    mean = float(total.mean() / k) if n else None
    average = float(total.mean()) if n else None
    item_sd = math.sqrt(variance) / k if n >= 2 else None
    reversed_labels = [labels[j] for j, name in enumerate(columns) if name in reverse]

    _table(pd.DataFrame([{
        "完整答卷": n, "题数": k, "反向题数": len(reverse), "Cronbach α": coefficient,
        "平均题分": mean, "题均分标准差": item_sd, "平均总分": average,
        "总分标准差": math.sqrt(variance) if n >= 2 else None,
    }]), "量表概览")
    _table(pd.DataFrame(diagnostics), "题项诊断")
    _table(pd.DataFrame(corrected), "题项计分分布")
    if reverse:
        _table(pd.DataFrame(original), "反向计分前的作答分布")
    if n:
        histogram = np.bincount(scored.ravel() - low, minlength=high - low + 1)
        _chart(pd.DataFrame({"分值": np.arange(low, high + 1), "选择次数": histogram}),
               kind="bar", x="分值", y="选择次数", title="完整答卷 · 各分值出现次数")
        _table(pd.DataFrame({"表格行号": np.flatnonzero(keep) + 2,
                             "总分": total, "题均分": total / k, "题数": k}), "逐人得分")
    if audit is not None:
        _table(audit, "排除明细")

    findings = []
    if n:
        findings.append(f"各题等权计分。平均总分为 {average:.5g}，平均题分为 {mean:.5g}。"
                        f"理论总分范围为 {low * k} 至 {high * k}。")
    else:
        findings.append("没有完整答卷。请核对量表范围、缺失标记和题项选择，本次只提供排除核对。")
    if coefficient is not None:
        findings.append(f"本样本的未标准化 Cronbach α = {coefficient:.5g}。")
    else:
        findings.append("完整答卷不足两份，α 无法计算。" if n < 2 else "总分无变异，α 无法计算。")
    if coefficient is not None and coefficient < 0:
        findings.append("α 为负，题间平均协方差为负。请复核方向、编码与题组内容，未自动翻转或删除任何题项。")
    constant = [d["题号"] for d in diagnostics if d["样本标准差"] == 0]
    if constant:
        findings.append("无变异题项仍在计分中，相关留空。请核对 " + "、".join(constant) + "。")
    negative = [d["题号"] for d in diagnostics if (d["修正项总相关"] or 0) < 0]
    if negative:
        findings.append("以下题项与其余题总分负相关，请回看原题和计分方向。"
                        + "、".join(negative) + "。")
    rules = _survey_rules(cfg, n)
    rules.extend([
        ("反向题为 " + "、".join(reversed_labels) + f"，使用 {low} + {high} − 原值。")
        if reverse else "本次未指定反向题。",
        "只接受规定范围内的整数分值。缺失、越界或格式有误即排除整份答卷，不插补。排除原因可重叠。",
        "原始和计分分布、逐人得分及所有删题诊断使用同一批完整答卷。题项诊断中的问题计数使用全部输入行。",
        "α 用题项样本方差之和与总分样本方差计算。修正项总相关为该题与其余题总分的 Pearson 相关。",
    ])
    limitations = [
        "题目须按设计测量同一构念。均分和原始 α 把等级间距近似视为相等。以 α 估计信度还需考虑本质 τ 等价及误差不相关等条件。",
        "α 受题数与样本影响，无法单独证明单维性或效度。请依据题意和研究设计判断方向，勿仅因删题后 α 上升就删题。",
        "相关任一侧无变异时留空。删题后不足两题、总分无变异或样本不足两人时，相应 α 留空。",
        "完整答卷与被排除者可能有系统差异。小样本估计可能不稳，本结果不解释分数高低的实际含义。",
    ]
    if n == 2:
        limitations.append("仅两份完整答卷，非恒定的两组数值相关必为 ±1，切勿据此判断题项质量。")
    return dict(
        kind="likert", method="问卷量表与内部一致性", variable="题均分",
        direction=f"{k} 题 · {low} 至 {high} 分 · 反向 {len(reverse)} 题",
        used=n, excluded=excluded, findings=findings, assumptions=rules, limitations=limitations,
        chartNote=("柱高为反向计分后各分值的总次数，每份完整答卷贡献 " + str(k) + " 次。横向查看题项分布可以逐题核对。")
        if n else "未绘图，所选表中没有完整有效的答卷。",
        measures={"alpha": coefficient, "mean": mean, "totalMean": average, "negativeItems": len(negative),
                  "itemCount": k, "reverseCount": len(reverse), **counts})
