def analyze(data, cfg):
    x, y = cfg["x"], cfg["y"]
    if x == y:
        raise ValueError("解释变量与结果变量需要不同列。")
    left, right = _numbers(data[x]), _numbers(data[y])
    reason = pd.Series("", index=data.index, dtype=str)
    reason.loc[left.isna()] = "解释变量缺失或无效"
    reason.loc[right.isna()] = "结果变量缺失或无效"
    reason.loc[left.isna() & right.isna()] = "两列均缺失或无效"
    valid = reason == ""
    _check_ids(data, valid, cfg.get("id"))
    X = left[valid].to_numpy(dtype=float)
    Y = right[valid].to_numpy(dtype=float)
    n = len(X)
    if n < 3 or np.ptp(X) == 0 or np.ptp(Y) == 0:
        raise ValueError("至少需要 3 对观测，两列都要有变化。")

    # 带截距的简单最小二乘回归。中心化可减少大数相减的误差。
    dx, dy = X - X.mean(), Y - Y.mean()
    sxx, syy = float(dx @ dx), float(dy @ dy)
    slope = float(dx @ dy) / sxx
    intercept = float(Y.mean() - slope * X.mean())
    fitted = Y.mean() + slope * dx
    residual = dy - slope * dx
    sse = float(residual @ residual)
    if sse <= 1e-24 * syy:
        raise ValueError("残差几乎为零，常规标准误与影响度诊断不稳定。请核实变量是否由同一公式计算。")
    mse = sse / (n - 2)
    r2 = 1 - sse / syy
    adj = 1 - (1 - r2) * (n - 1) / (n - 2)
    level = float(cfg["confidence"])
    test = _inference(slope, math.sqrt(mse / sxx), n - 2, level)
    intercept_test = _inference(intercept, math.sqrt(mse * (1/n + X.mean()**2/sxx)), n - 2, level)
    h = 1/n + dx**2/sxx
    usable = 1 - h > 1e-12
    weight = np.where(usable, 1 - h, np.nan)
    student = residual / np.sqrt(mse * weight)
    cook = (residual**2 / (2*mse)) * h / weight**2
    hc3 = float(np.sqrt(np.sum((dx / sxx * residual / weight)**2))) if usable.all() else None
    estimates = pd.DataFrame([
        {"参数": "截距"} | _inference_frame(intercept_test),
        {"参数": x} | _inference_frame(test),
    ])
    _table(estimates, "回归系数")
    diagnostic = pd.DataFrame({"数据行序号": data.index[valid] + 1, "拟合值": fitted,
        "残差": residual, "内部学生化残差": student, "杠杆值": h, "Cook D": cook})
    diagnostic.to_csv(_out / "逐行诊断.csv", index=False, encoding="utf-8-sig")
    influential = diagnostic.dropna(subset=["Cook D"]).nlargest(5, "Cook D")
    rows = "、".join(str(i) for i in influential["数据行序号"])
    visible = _sample(pd.DataFrame({x:X, y:Y}), 1000)
    _chart(visible, x=x, y=y, kind="scatter", title="观测值与最小二乘拟合", guide=(intercept, slope))
    _chart(_sample(diagnostic, 1000), x="拟合值", y="残差", kind="scatter",
           title="残差与拟合值", guide=(0, 0))
    _table(influential, "按 Cook D 排序的复核行")
    unstable = "、".join(str(i) for i in data.index[valid][~usable] + 1)
    sensitivity = (f"作为敏感性对照，斜率的 HC3 标准误为 {hc3:.5g}。"
                   if hc3 is not None else f"第 {unstable} 数据行的杠杆值接近 1。请优先复核，该行的部分诊断量与模型的 HC3 标准误无法可靠计算。")
    return dict(
        kind="regression", method="一元线性回归与影响度诊断", variable="回归斜率",
        direction=f"{x} 每增加 1 单位时 {y} 的预计变化", used=n, excluded=_audit(reason), interval=test,
        measures={"R²": r2, "adjusted R²": adj, "slope": slope, "intercept": intercept,
                  "residual SD": math.sqrt(mse), "HC3 SE": hc3, "max Cook D": float(influential["Cook D"].max())},
        findings=[
            f"纳入 {n} 个有效观察。拟合方程为 {y} = {intercept:.5g} {slope:+.5g} × {x}。",
            _results("回归斜率", test),
            f"R² = {r2:.5g}，调整 R² = {adj:.5g}，残差标准差 = {math.sqrt(mse):.5g}。",
            sensitivity, "优先复核数据行 " + rows + "。这些行按 Cook 距离排序，没有自动删除。",
        ],
        assumptions=[
            "按两列完整记录拟合含截距的模型。要求均值关系近似线性，观测独立，给定解释变量时误差均值为零。",
            "上面的 t 检验与置信区间使用经典标准误，依赖同方差及小样本下近似正态的误差。HC3 只作为标准误对照。",
        ],
        limitations=[
            "请检查残差图的弯曲、漏斗形或分组结构。高杠杆点或较大 Cook 距离提示需要核查，不能单凭排序剔除记录。",
            "R² 描述样本内拟合，不能证明因果关系、排除混杂或保证样本外预测。重复测量、时间序列和聚类样本需另行建模。",
        ],
        chartNote="第一幅实线是拟合线，第二幅参考线对应零残差。各图按输入顺序均匀展示至多 1,000 行。诊断 CSV 保留所有有效行。")
