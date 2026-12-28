def analyze(data, cfg):
    before, after = cfg["x"], cfg["y"]
    if before == after:
        raise ValueError("前测和后测需使用不同列。")
    first, second = _numbers(data[before]), _numbers(data[after])
    reason = pd.Series("", index=data.index, dtype=str)
    reason.loc[first.isna()] = "前测缺失或无效"
    reason.loc[second.isna()] = "后测缺失或无效"
    reason.loc[first.isna() & second.isna()] = "前后测均缺失或无效"
    valid = reason == ""
    _check_ids(data, valid, cfg.get("id"))
    A = first[valid].to_numpy(dtype=float)
    B = second[valid].to_numpy(dtype=float)
    n = len(A)
    if n < 2:
        raise ValueError("至少需要两对完整记录。不要把不同对象拼成一对。")

    # 每对对象只产生一个差值，方向固定为后测减前测。
    delta = B - A
    sd = float(delta.std(ddof=1))
    if sd <= np.finfo(float).eps * 8 * max(abs(delta)):
        raise ValueError("所有配对差值相同或几乎相同，不能计算可靠的 t 统计量。")
    test = _inference(float(delta.mean()), sd / math.sqrt(n), n - 1, float(cfg["confidence"]))
    effect = float(delta.mean()) / sd
    _table(pd.DataFrame({
        "测量": [before, after, "配对差值"], "有效对数": [n] * 3,
        "均值": [A.mean(), B.mean(), delta.mean()],
        "标准差": [A.std(ddof=1), B.std(ddof=1), sd],
    }), "有效配对描述统计")
    _table(pd.DataFrame([_inference_frame(test) | {"配对 dz": effect}]), "配对差值推断")
    complete = pd.DataFrame({before: A, after: B})
    _chart(_sample(complete, 100), kind="paired", title="同一对象的两次测量", axis="观测值")
    _chart(pd.Series(delta, name="后测 − 前测"), kind="histogram",
           title="配对差值分布", bins=min(20, max(3, round(math.sqrt(n)))))
    return dict(
        kind="paired", method="配对样本 t 检验", variable="配对均值差",
        direction=f"{after} − {before}", used=n, excluded=_audit(reason), interval=test,
        measures={"dz": effect, "sd_difference": sd},
        findings=[
            f"纳入 {n} 对。前测 {before} 均值 {A.mean():.5g}，后测 {after} 均值 {B.mean():.5g}。",
            _results("后测减前测的均值差", test),
            f"配对差值的样本标准差为 {sd:.5g}，标准化差值 dz = {effect:.5g}。",
        ],
        assumptions=[
            "每一行对应同一观察对象的两次测量，各对相互独立。不重新排序配对。任一次缺失或非有限均整对排除。",
            "差值分布应适合均值推断。小样本下需特别复核差值的偏态和极端值。",
        ],
        limitations=[
            "区间估计原单位的平均差值。dz 的分母是配对差值标准差，不宜与独立组 d 直接比较。",
            "前后变化本身不能排除时间趋势、选择偏差或其他同时变化的因素，不足以确定干预效应。",
        ],
        chartNote="每条线对应一个完整配对，按输入顺序均匀选取至多 100 对。直方图和推断使用全部完整配对。")
