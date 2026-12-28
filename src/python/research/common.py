# 工作室从当前主表读取。独立运行时，将脚本与 data 目录放在一起。
def _numbers(column):
    return pd.to_numeric(column.str.strip(), errors="coerce").replace([np.inf, -np.inf], np.nan)


def _check_ids(data, valid, key):
    if not key:
        return
    ids = data.loc[valid, key].str.strip()
    if (ids == "").any() or ids.duplicated().any():
        raise ValueError("有效记录中存在空白或重复的对象编号。请先核对一人一行，不能把重复测量当作独立观察。")


def _audit(reasons):
    skipped = reasons[reasons != ""]
    if len(skipped):
        pd.DataFrame({"数据行序号": skipped.index + 1, "原因": skipped.to_numpy()}).to_csv(
            _out / "排除记录.csv", index=False, encoding="utf-8-sig")
    return [f"{key} {count} 行" for key, count in skipped.value_counts().items()]


def _chart(frame, **options):
    # 大表只精简显示。所有推断和回归诊断使用全部有效记录。
    if "plot" in globals():
        plot(frame, **options)


def _table(data, title):
    if "files" in globals() and "display" in globals():
        display(data, title=title)
    else:
        print(title, "\n", data.to_string(index=False))
        data.to_csv(_out / (title + ".csv"), index=False, encoding="utf-8-sig")


def _sample(rows, limit):
    if len(rows) <= limit:
        return rows
    return rows.iloc[np.linspace(0, len(rows) - 1, limit, dtype=int)]


def _run():
    global _out
    local = "files" in globals()
    base = Path.cwd() if local else Path(__file__).resolve().parent
    source = files[0] if local else base / "data" / "input.csv.txt"
    _out = base / "output"
    _out.mkdir(exist_ok=True)
    table = pd.read_csv(source, dtype=str, keep_default_na=False, skip_blank_lines=False)
    config = dict(_options)
    config_file = base / "parameters.json"
    custom = json.loads(config_file.read_text(encoding="utf-8")) if not local and config_file.exists() else globals().get("params", {})
    config.update(custom)
    result = analyze(table, config)
    if config.get("id"):
        result["assumptions"].append(f"已按 {config['id']} 核对有效记录编号，未发现空白或重复编号。")
    elif result["kind"] != "clean":
        result["assumptions"].append("未指定对象编号。请自行核对观察的独立性和记录的对应关系。")
    result.update(version=1, total=len(table), settings=config, defaults=_options,
                  versions={"Python": platform.python_version(), "NumPy": np.__version__,
                            "pandas": pd.__version__})
    print(result["method"])
    print(f"输入 {len(table)} 行，纳入 {result['used']} 行。")
    for line in result["findings"] + result["limitations"]:
        print(line)
    (_out / "分析记录.json").write_text(
        json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2), encoding="utf-8")
    return result


analysis = _run()
