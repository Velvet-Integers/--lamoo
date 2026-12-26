import java.io.IOException;
import java.io.PushbackReader;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A dependency-free reader for the lab's Enterprise trial export.
 * Only aggregate fields go to stdout. Errors refer to logical records, never cell contents.
 */
public final class TrialReport {
    private static final List<String> HEADER = List.of(
        "recorded_at", "variant", "tester", "completed", "correct", "checked", "seconds", "timing", "note"
    );
    private static final List<String> ORDER = List.of("Baseline", "A", "B", "C");
    private static final BigDecimal HOUR = BigDecimal.valueOf(3600);

    // The app emits CRLF records, doubled quotes and free-form multiline notes.
    private static final class Csv {
        final PushbackReader reader;
        int record = 1;

        Csv(PushbackReader reader) throws IOException {
            this.reader = reader;
            int first = reader.read();
            if (first >= 0 && first != '\ufeff') reader.unread(first);
        }

        IllegalArgumentException error(String reason) {
            return new IllegalArgumentException("Record " + record + " - " + reason);
        }

        List<String> next() throws IOException {
            List<String> row = new ArrayList<>(HEADER.size());
            StringBuilder cell = new StringBuilder();
            boolean quoted = false;
            boolean closed = false;
            for (;;) {
                int ch = reader.read();
                if (cell.length() > 65_536) throw error("cell exceeds 65536 characters");
                if (quoted) {
                    if (ch < 0) throw error("unterminated quoted field");
                    if (ch == '"') {
                        int after = reader.read();
                        if (after == '"') cell.append('"');
                        else {
                            if (after >= 0) reader.unread(after);
                            quoted = false;
                            closed = true;
                        }
                    } else cell.append((char) ch);
                    continue;
                }
                if (ch == -1 || ch == '\r' || ch == '\n' || ch == ',') {
                    if (ch < 0 && row.isEmpty() && cell.isEmpty() && !closed) return null;
                    if (row.size() == HEADER.size()) throw error("too many columns");
                    row.add(cell.toString());
                    if (ch == ',') {
                        cell.setLength(0);
                        closed = false;
                        continue;
                    }
                    if (ch == '\r') {
                        int after = reader.read();
                        if (after >= 0 && after != '\n') reader.unread(after);
                    }
                    if (row.size() != HEADER.size()) throw error("expected nine columns");
                    return row;
                }
                if (closed) throw error("unexpected character after closing quote");
                if (ch == '"') {
                    if (!cell.isEmpty()) throw error("unexpected quote");
                    quoted = true;
                } else cell.append((char) ch);
            }
        }
    }

    private static BigDecimal number(String value) {
        if (value.length() > 48) throw new NumberFormatException();
        BigDecimal result = new BigDecimal(value);
        if (result.signum() < 0 || Math.abs((long) result.scale()) > 340
                || !Double.isFinite(result.doubleValue())) throw new NumberFormatException();
        return result;
    }

    private static final class Group {
        int count;
        long correct, checked;
        final List<BigDecimal> completed = new ArrayList<>();

        void add(List<String> row, Csv csv) {
            if (!List.of("true", "false").contains(row.get(3))) throw csv.error("invalid completion flag");
            if (!List.of("stopwatch", "manual").contains(row.get(7))) throw csv.error("invalid timing mode");
            try {
                Instant.parse(row.get(0));
                long hits = number(row.get(4)).longValueExact();
                long total = number(row.get(5)).longValueExact();
                if (hits > total) throw csv.error("correct exceeds checked");
                BigDecimal duration = number(row.get(6));
                count = Math.incrementExact(count);
                correct = Math.addExact(correct, hits);
                checked = Math.addExact(checked, total);
                if (Boolean.parseBoolean(row.get(3))) completed.add(duration);
            } catch (DateTimeParseException ex) {
                throw csv.error("invalid timestamp");
            } catch (ArithmeticException | NumberFormatException ex) {
                throw csv.error("invalid count or duration");
            }
        }

        BigDecimal median() {
            int size = completed.size();
            if (size == 0) return null;
            Collections.sort(completed);
            return completed.get((size - 1) / 2).add(completed.get(size / 2)).divide(BigDecimal.valueOf(2));
        }
    }

    private static String fixed(BigDecimal n) {
        return n == null ? "" : n.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    private static String percentage(long n, long total) {
        if (total == 0) return "";
        return BigDecimal.valueOf(n).movePointRight(2)
                .divide(BigDecimal.valueOf(total), 2, RoundingMode.HALF_UP).toPlainString();
    }

    private static void report(String[] args) throws IOException {
        if (args.length != 1 && args.length != 3)
            throw new IllegalArgumentException("Usage - TrialReport.java trials.csv [runs_per_month hourly_cost]");
        BigDecimal runs = null, cost = null;
        if (args.length == 3) {
            try {
                runs = number(args[1]);
                cost = number(args[2]);
                if (runs.signum() <= 0 || cost.signum() <= 0) throw new NumberFormatException();
            } catch (NumberFormatException ex) {
                throw new IllegalArgumentException("Supply positive monthly runs and hourly cost.");
            }
        }

        Map<String, Group> stats = new LinkedHashMap<>();
        for (String name : ORDER) stats.put(name, new Group());
        try (var reader = new PushbackReader(Files.newBufferedReader(Path.of(args[0]), StandardCharsets.UTF_8))) {
            Csv csv = new Csv(reader);
            if (!HEADER.equals(csv.next())) throw csv.error("expected the Enterprise Trials CSV header");
            while (true) {
                csv.record++;
                List<String> row = csv.next();
                if (row == null) break;
                Group group = stats.get(row.get(1));
                if (group == null) throw csv.error("unknown variant");
                group.add(row, csv);
            }
        }

        BigDecimal baseline = stats.get("Baseline").median();
        System.out.println("variant,trials,completed,completion_pct,accuracy_pct,median_seconds,hours_saved_month,cost_saved_month");
        for (var entry : stats.entrySet()) {
            Group group = entry.getValue();
            if (group.count == 0) continue;
            BigDecimal median = group.median();
            String hours = "", money = "";
            if (!entry.getKey().equals("Baseline") && baseline != null && median != null && runs != null) {
                BigDecimal seconds = baseline.subtract(median).multiply(runs);
                hours = seconds.divide(HOUR, 2, RoundingMode.HALF_UP).toPlainString();
                money = seconds.multiply(cost).divide(HOUR, 2, RoundingMode.HALF_UP).toPlainString();
            }
            int done = group.completed.size();
            System.out.println(String.join(",", entry.getKey(), String.valueOf(group.count), String.valueOf(done),
                    percentage(done, group.count), percentage(group.correct, group.checked), fixed(median), hours, money));
        }
    }

    public static void main(String[] args) {
        try {
            report(args);
        } catch (IOException | java.nio.file.InvalidPathException ex) {
            System.err.println("Cannot read the Trials CSV as a UTF-8 file.");
            System.exit(1);
        } catch (IllegalArgumentException ex) {
            System.err.println(ex.getMessage());
            System.exit(2);
        }
    }
}
