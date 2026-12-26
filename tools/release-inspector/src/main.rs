//! Inspect the envelope produced by buildDocument. No HTML or JS is executed.
//! This deliberately recognises only the lab format, not arbitrary web pages.
use serde_json::{json, Deserializer, Value};
use std::env;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::process::ExitCode;

const MAX_BYTES: u64 = 64 * 1024 * 1024;
const BEGIN: &str = "<body>\n<div class=\"rel\" data-release=\"";
const SPEC: &str = "</div><div id=\"app\"></div>\n<script>window.__SPEC__=";
const STATE: &str = ";window.__STATE__=";
const USAGE: &str = "Usage - release-inspector [--require-blank] release.html";
type Check<T> = Result<T, &'static str>;

fn read(path: &Path) -> Check<String> {
    let mut text = String::new();
    File::open(path)
        .map_err(|_| "Cannot open input file.")?
        .take(MAX_BYTES + 1)
        .read_to_string(&mut text)
        .map_err(|_| "Expected readable UTF-8 HTML.")?;
    if text.len() as u64 > MAX_BYTES {
        return Err("Release is larger than 64 MiB.");
    }
    Ok(text)
}

// Read a complete JSON value first. User labels can themselves contain the state delimiter.
fn take_json(input: &str) -> Check<(Value, &str)> {
    let mut values = Deserializer::from_str(input).into_iter::<Value>();
    let value = values
        .next()
        .and_then(Result::ok)
        .ok_or("Malformed embedded JSON.")?;
    Ok((value, &input[values.byte_offset()..]))
}

fn inspect(input: &str) -> Check<Value> {
    let text = input.replace("\r\n", "\n");
    if text.matches(BEGIN).count() != 1 || text.matches(SPEC).count() != 1 {
        return Err(
            "Expected one versioned Lab release. Choose Release rather than plain HTML export.",
        );
    }
    let (_, body) = text.split_once(BEGIN).ok_or("Missing release.")?;
    let (stamp, script) = body.split_once(SPEC).ok_or("Invalid release envelope.")?;
    let (version, credit) = stamp
        .split_once("\"><b>Release v")
        .ok_or("Malformed version.")?;
    let number = version
        .parse::<u32>()
        .map_err(|_| "Invalid release number.")?;
    if number == 0
        || version != number.to_string()
        || !credit.starts_with(&format!("{version}</b> · by "))
    {
        return Err("Invalid or inconsistent release number.");
    }
    // Neither licence text nor author names determine the export choice.
    let header = credit.split("<p>").next().ok_or("Missing credit.")?;
    let includes_data = match header.rsplit(" · ").next() {
        Some("includes the author's data") => true,
        Some("starts with blank data") => false,
        _ => return Err("Unknown release data declaration."),
    };
    let (spec, rest) = take_json(script)?;
    // safeJson escapes every < in string data. Parse the final value up to the exact closing tag.
    let (encoded, tail) = rest
        .strip_prefix(STATE)
        .ok_or("Missing state block.")?
        .split_once(";</script>\n<script>")
        .ok_or("Missing runtime.")?;
    let state: Value = serde_json::from_str(encoded).map_err(|_| "Malformed state JSON.")?;
    if !tail.trim_end().ends_with("</script>\n</body>\n</html>") {
        return Err("Malformed or incomplete runtime envelope.");
    }

    let pattern = spec["pattern"].as_str().ok_or("No interface pattern.")?;
    if !matches!(
        pattern,
        "table" | "board" | "finder" | "checklist" | "calculator" | "matrix" | "form"
    ) {
        return Err("Unknown interface pattern.");
    }
    let source = spec["rowSource"].as_str().ok_or("Missing row source.")?;
    if !matches!(source, "empty" | "dataset" | "source") {
        return Err("Unknown row source.");
    }
    let fields = spec["fields"].as_array().ok_or("Missing fields.")?;
    let inputs = spec["inputs"].as_array().ok_or("Missing inputs.")?;
    let rows = spec["rows"].as_array().ok_or("Missing rows.")?;
    if rows.iter().any(|r| !r.is_array()) {
        return Err("Malformed row list.");
    }
    let mut choices = 0;
    for item in fields.iter().chain(inputs) {
        choices += item["options"]
            .as_array()
            .ok_or("Malformed option list.")?
            .len();
    }
    let has_state = !state.is_null();
    if !includes_data && (!rows.is_empty() || source != "empty" || has_state) {
        return Err("Blank stamp conflicts with the row source, rows or saved state.");
    }

    // Never copy arbitrary input text into stdout or diagnostics.
    Ok(json!({
        "release_version": number, "pattern": pattern, "includes_data": includes_data,
        "row_source": source, "rows": rows.len(), "saved_state": has_state,
        "fields": fields.len(), "inputs": inputs.len(), "choice_values": choices
    }))
}

fn run() -> Check<ExitCode> {
    let mut args = env::args_os().skip(1);
    let first = args.next().ok_or(USAGE)?;
    if first == "--help" || first == "-h" {
        println!("{USAGE}");
        return Ok(ExitCode::SUCCESS);
    }
    let strict = first == "--require-blank";
    let path = if strict {
        args.next().ok_or(USAGE)?
    } else {
        first
    };
    if args.next().is_some() {
        return Err(USAGE);
    }
    let summary = inspect(&read(Path::new(&path))?)?;
    println!("{summary}");
    if strict && summary["includes_data"] == true {
        eprintln!("The author opted to include data. A blank release is required.");
        return Ok(ExitCode::from(3));
    }
    Ok(ExitCode::SUCCESS)
}

fn main() -> ExitCode {
    run().unwrap_or_else(|why| {
        eprintln!("{why}");
        ExitCode::from(2)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release() -> String {
        let spec = json!({"pattern":"board","rowSource":"empty","title":"private;window.__STATE__=label",
             "fields":[{"options":["Private option"]}],"inputs":[{"options":["a","b"]}],"rows":[]});
        format!("{BEGIN}2\"><b>Release v2</b> · by User · 2026-01-01 · starts with blank data<p>includes the author's data</p>{SPEC}{spec}{STATE}null;</script>\n<script>void 0</script>\n</body>\n</html>")
    }

    #[test]
    fn reads_choice_counts_without_names_or_licence_text() {
        let report = inspect(&release().replace('\n', "\r\n")).unwrap();
        assert_eq!(report["choice_values"], 3);
        assert_eq!(report["includes_data"], false);
        assert!(!report.to_string().to_lowercase().contains("private"));
    }
    #[test]
    fn rejects_blank_conflicts() {
        let input = release();
        for bad in [
            input.replace("=null;", "={};"),
            input.replace("\"empty\"", "\"dataset\""),
            input.replace("\"rows\":[]", "\"rows\":[[\"x\"]]"),
        ] {
            assert!(inspect(&bad).is_err());
        }
    }
    #[test]
    fn rejects_unsupported_stamps_and_truncation() {
        let input = release();
        for bad in [
            input.replace("Release v2", "Release v7"),
            input.repeat(2),
            input.replace("=null;", "=x();"),
            input.replace("</html>", ""),
            input.replace("starts with blank data", "unknown"),
            input.replace("board", "anything"),
        ] {
            assert!(inspect(&bad).is_err());
        }
    }
}
