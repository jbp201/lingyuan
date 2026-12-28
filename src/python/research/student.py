# Student t 的双侧尾概率。以不完全 Beta 函数连分式求值，
# 再用单调二分法计算临界值。公式出处见分析报告。
def _fraction(a, b, x):
    def protect(value):
        if abs(value) < 1e-280:
            return math.copysign(1e-280, value)
        return value

    c = 1.0
    d = 1.0 / protect(1 - x * (a + b) / (a + 1))
    estimate = d
    for k in range(1, 401):
        offset = a + 2 * k
        even = k * (b - k) * x / ((offset - 1) * offset)
        odd = -(a + k) * (a + b + k) * x / (offset * (offset + 1))
        for coefficient in (even, odd):
            c = protect(1 + coefficient / c)
            d = 1.0 / protect(1 + coefficient * d)
            factor = c * d
            estimate *= factor
        if abs(factor - 1) <= 2e-14:
            return estimate
    raise ArithmeticError("尾概率未能收敛，请复核数据尺度。")


def _t_tail(t, df):
    if df <= 0 or not math.isfinite(df) or not math.isfinite(t):
        raise ValueError("统计量或自由度无效，请核对样本。")
    a, b = df / 2, 0.5
    x = df / (df + t * t)
    if x >= 1:
        return 1.0
    if x <= 0:
        return 0.0
    scale = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
        + a * math.log(x) + b * math.log1p(-x)
    )
    if x < (a + 1) / (a + b + 2):
        tail = scale * _fraction(a, b, x) / a
    else:
        tail = 1 - scale * _fraction(b, a, 1 - x) / b
    return max(0.0, min(1.0, tail))


def _inference(estimate, se, df, confidence):
    if not math.isfinite(se) or se <= 0 or not math.isfinite(estimate):
        raise ValueError("标准误为零或无效，不能可靠计算区间。请检查常数、重复列或数值尺度。")
    if confidence not in (90, 95, 99):
        raise ValueError("置信水平可选 90、95 或 99。")
    low, high = 0.0, 128.0
    for _ in range(54):
        mid = (low + high) / 2
        if _t_tail(mid, df) > 1 - confidence / 100:
            low = mid
        else:
            high = mid
    t = estimate / se
    return dict(estimate=float(estimate), se=float(se), df=float(df), t=float(t),
                p=_t_tail(t, df), confidence=int(confidence),
                lower=float(estimate - high * se), upper=float(estimate + high * se))


def _results(name, values):
    v = values
    coverage = str(v["confidence"]) + "%"
    p = "p < 0.0001" if v["p"] < .0001 else f"p = {v['p']:.4f}"
    return (f"{name}为 {v['estimate']:.5g}，{coverage} 置信区间 "
            f"[{v['lower']:.5g}, {v['upper']:.5g}]。"
            f"双侧 t({v['df']:.4g}) = {v['t']:.5g}，{p}。")


def _inference_frame(values):
    return {"估计值": values["estimate"], "标准误": values["se"],
            "置信下限": values["lower"], "置信上限": values["upper"],
            "t": values["t"], "自由度": values["df"], "双侧 p": values["p"]}
