def analyze(data, cfg):
    # 始终从字符串读取，保留编号中的前导零。修改只发生在副本上。
    clean = data.copy()
    reason = pd.Series("", index=clean.index, dtype=str)
    blanks = pd.Series(False, index=clean.index)
    duplicates = blanks.copy()
    markers = {v.strip() for v in str(cfg["markers"]).split(",") if v.strip()}
    changes = []
    for name in clean:
        series = clean[name]
        stripped = series.str.strip() if cfg["trim"] else series
        trims = int((series != stripped).sum())
        selected = stripped.isin(markers)
        clean[name] = stripped.mask(selected, "")
        changes.append({"字段": name, "去除两端空白": trims, "标记转为空白": int(selected.sum()),
                        "原始空白": int((series == "").sum()), "处理后空白": int((clean[name] == "").sum())})
    if cfg["dropBlank"]:
        blanks = clean.eq("").all(axis=1)
        reason.loc[blanks] = "整行空白"
    if cfg["dropDuplicates"]:
        duplicates.loc[~blanks] = clean.loc[~blanks].duplicated(keep="first")
        reason.loc[duplicates] = "与在先整行内容相同"
    kept = clean.loc[reason == ""]
    trimmed = sum(item["去除两端空白"] for item in changes)
    replaced = sum(item["标记转为空白"] for item in changes)
    _table(pd.DataFrame(changes), "逐列清洗记录")
    _table(kept.head(20), "清洗后预览")
    kept.to_csv(_out / "清洗数据.csv", index=False, encoding="utf-8-sig")
    totals = pd.DataFrame({"分类": ["保留", "排除空行", "排除重复行"],
                           "行数": [len(kept), int(blanks.sum()), int(duplicates.sum())]})
    _chart(totals, x="分类", y="行数", kind="bar", title="清洗前后记录去向")
    return dict(
        kind="clean", method="数据清洗与逐行复核", variable="保留记录", direction="原始表 → 清洗副本",
        used=len(kept), excluded=_audit(reason),
        measures={"trimmed": trimmed, "replaced": replaced,
                  "blank rows": int(blanks.sum()), "duplicates": int(duplicates.sum())},
        findings=[
            f"保留 {len(kept)} 行，排除 {int(blanks.sum())} 个整行空白和 {int(duplicates.sum())} 个重复行。",
            f"清除 {trimmed} 格首尾空白，将 {replaced} 个指定标记改为空白。未填补缺失值。",
        ],
        assumptions=[
            "按表中原始顺序读取文本。依次执行已勾选的去空白、标记转换、移除空行、去重步骤。",
            "去重比较清洗后全部字段，保留第一条。原始行号从标题后的第一条数据记为 1。",
        ],
        limitations=[
            "重复内容可能是实际发生的独立观察。请核对研究单位和排除记录，再决定是否采用清洗副本。",
            "缺失标记只做精确匹配，空白不代表零。清洗不会验证数据的真实性。",
        ],
        chartNote="每条记录只归入一种去向。逐列空白数统计在删除记录之前。")
