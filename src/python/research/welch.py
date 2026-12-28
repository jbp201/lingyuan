def analyze(data, cfg):
    group, variable = cfg["group"], cfg["y"]
    a, b = str(cfg["first"]).strip(), str(cfg["second"]).strip()
    if not a or not b or a == b or variable == group:
        raise ValueError("请选择两个不同组别，以及独立的数值列。")
    names = data[group].str.strip()
    values = _numbers(data[variable])
    reason = pd.Series("", index=data.index, dtype=str)
    reason.loc[names == ""] = "分组缺失"
    reason.loc[(names != "") & ~names.isin([a, b])] = "其他组别"
    reason.loc[names.isin([a, b]) & values.isna()] = "数值缺失、无法转换或非有限"
    valid = reason == ""
    _check_ids(data, valid, cfg.get("id"))
    A = values[valid & (names == a)].to_numpy(dtype=float)
    B = values[valid & (names == b)].to_numpy(dtype=float)
    n1, n2 = len(A), len(B)
    if min(n1, n2) < 2:
        raise ValueError("选中两组各需至少两条有效记录。")

    # Welch 允许两组方差不同。方向固定为组 A 减组 B。
    s1, s2 = float(A.var(ddof=1)), float(B.var(ddof=1))
    v1, v2 = s1 / n1, s2 / n2
    if v1 + v2 <= 0:
        raise ValueError("两组均无样本内变异，不能计算 Welch 检验。")
    df = (v1 + v2)**2 / (v1**2 / (n1 - 1) + v2**2 / (n2 - 1))
    difference = float(A.mean() - B.mean())
    test = _inference(difference, math.sqrt(v1 + v2), df, float(cfg["confidence"]))
    effect = difference / math.sqrt((s1 + s2) / 2)
    _table(pd.DataFrame({
        "组别": [a, b], "有效数": [n1, n2], "均值": [A.mean(), B.mean()],
        "标准差": [A.std(ddof=1), B.std(ddof=1)],
    }), "两组描述统计")
    _table(pd.DataFrame([_inference_frame(test) | {"非合并 d": effect}]), "均值差推断")
    points = pd.DataFrame({"A · " + a: _sample(pd.Series(A), 140).reset_index(drop=True),
                           "B · " + b: _sample(pd.Series(B), 140).reset_index(drop=True)})
    _chart(points, kind="dots", title=variable + " · 两组分布", axis=variable)
    return dict(
        kind="welch", method="独立样本 Welch t 检验",
        direction=f"{a} − {b}", variable=variable, used=n1 + n2,
        excluded=_audit(reason), interval=test,
        measures={"d": effect, "n1": n1, "n2": n2},
        findings=[
            f"分析 {variable}。{a} 组 n = {n1}，均值 {A.mean():.5g}。{b} 组 n = {n2}，均值 {B.mean():.5g}。",
            _results("两组原始均值差", test),
            f"以两组样本方差平均数的平方根为分母，非合并标准化差值 d = {effect:.5g}。",
        ],
        assumptions=[
            "每行一个独立观察，两组互不重叠。数据按分组列匹配，排除空白组名、其他组别及无效数值。",
            "分组内分布应适合均值推断。小样本须特别检查严重偏态与极端值。自由度采用 Welch–Satterthwaite 近似。",
        ],
        limitations=[
            "区间针对原始均值差，不是标准化差值的区间。组间差异不能单独证明因果关系。",
            "同一对象前后测、按班级聚类或重复观测需要与设计匹配的方法。",
        ],
        chartNote="每组按输入顺序均匀选取至多 140 个点，水平位置仅为避免重叠。统计计算使用全部有效记录。")
