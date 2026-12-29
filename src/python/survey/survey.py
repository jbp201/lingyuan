# 每行一份答卷。默认只纳入选定题目全都有效的行。
def _survey_columns(data, cfg, columns):
    key = cfg.get("id", "")
    names = columns + ([key] if key else [])
    if any(not isinstance(x, str) or not x or x not in data.columns for x in names):
        raise ValueError("找不到选中的问卷字段，请核对主表与设置。")
    if len(names) != len(set(names)):
        raise ValueError("请将分析字段与编号分开，同一字段不能重复使用。")
    if any(len(x) > 240 for x in names) or len(json.dumps(cfg, ensure_ascii=False).encode()) > 15000:
        raise ValueError("问卷字段名称或参数过长，请简化为题号或短标题。")
    text = cfg.get("markers", "")
    if not isinstance(text, str):
        raise ValueError("缺失标记需用文本填写。")
    for symbol in "，、；;":
        text = text.replace(symbol, ",")
    return {""} | {v.strip() for v in text.split(",")}


def _survey_audit(data, cfg, labels, problems):
    # 覆盖全部原因，不把一行中的多种问题累加为多份问卷。
    flags = {name: mask.any(axis=1) for name, mask in problems.items()}
    excluded = np.logical_or.reduce(list(flags.values()))
    valid = ~excluded
    _check_ids(data, pd.Series(valid, index=data.index), cfg.get("id"))
    indices = np.flatnonzero(excluded)
    audit = None
    if len(indices):
        audit = {"表格行号": indices + 2}
        for name, mask in problems.items():
            audit[name] = ["、".join(labels[j] for j in np.flatnonzero(mask[i])) for i in indices]
        audit = pd.DataFrame(audit)
    counts = {name: int(mask.sum()) for name, mask in flags.items()}
    excluded_text = [f"{key} {n} 行" for key, n in counts.items() if n]
    return valid, excluded_text, counts, audit


def _survey_rules(cfg, n):
    missing = "空白及所填缺失标记" if cfg.get("markers", "").strip() else "空白"
    rules = [
        f"按文本读取，去除两端空白。{missing}视为缺失。每份答卷只计一次，缺失处理只涉及选定的分析字段。",
        "表头为第 1 行，数据从第 2 行起。逐行核对见本机结果表。"
    ]
    if n < 2:
        rules.append("有效答卷不足两份，无法估计样本变异或据此进行推断。")
    return rules
