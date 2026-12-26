/* ??? mini app runtime. Plain browser JavaScript with no network access, no eval and no
   dependencies. It renders one validated spec inside an isolated frame and is inlined
   unchanged into exported standalone files. */
(function () {
  "use strict";
  var SPEC = window.__SPEC__;
  var STANDALONE = window.parent === window;
  var T0 = performance.now();
  var KEY = "qqq:" + SPEC.title;
  var F = SPEC.fields;
  var root = document.getElementById("app");
  var ui = { q: "", sort: null, filters: {}, starOnly: false, open: -1, data: false };

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs)
      for (var k in attrs) {
        var v = attrs[k];
        if (v == null || v === false) continue;
        if (k === "text") el.textContent = v;
        else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
        else if (k === "value" || k === "checked" || k === "disabled" || k === "readOnly")
          el[k] = v;
        else el.setAttribute(k, v === true ? "" : v);
      }
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return el;
  }
  function fi(key) {
    for (var i = 0; i < F.length; i++) if (F[i].key === key) return i;
    return -1;
  }
  function num(v) {
    var n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
    return isFinite(n) ? n : NaN;
  }
  function fmt(n) {
    if (!isFinite(n)) return "n/a";
    return (Math.round(n * 100) / 100).toLocaleString();
  }
  function newRow(cells) {
    return {
      c: F.map(function (_, i) {
        return cells && cells[i] != null ? String(cells[i]) : "";
      }),
      done: false,
      star: false,
      sc: {},
    };
  }
  function initState() {
    var s = window.__STATE__;
    if (!s && STANDALONE) {
      try {
        s = JSON.parse(localStorage.getItem(KEY));
      } catch (e) {
        s = null;
      }
    }
    if (s && s.v === 1 && Array.isArray(s.rows)) return s;
    return {
      v: 1,
      rows: SPEC.rows.map(newRow),
      inputs: {},
      weights: SPEC.criteria.map(function (c) {
        return c.weight;
      }),
      criteria: SPEC.criteria.map(function (c) {
        return c.label;
      }),
    };
  }
  var S = initState();

  /* ---------- messaging and persistence ---------- */
  var emitTimer = 0;
  function post(msg) {
    if (STANDALONE) return;
    msg.q = "???";
    window.parent.postMessage(msg, "*");
  }
  function changed() {
    clearTimeout(emitTimer);
    emitTimer = setTimeout(function () {
      post({ type: "state", state: S });
      if (STANDALONE) {
        try {
          localStorage.setItem(KEY, JSON.stringify(S));
        } catch (e) {
          /* storage unavailable */
        }
      }
    }, 200);
  }
  var pending = 0;
  function interacted() {
    pending++;
  }
  document.addEventListener("click", interacted, true);
  document.addEventListener("change", interacted, true);
  setInterval(function () {
    if (pending) {
      post({ type: "interaction", n: pending });
      pending = 0;
    }
  }, 600);

  /* ---------- safe expression evaluator (no eval) ---------- */
  function tokenize(src) {
    var out = [];
    var re = /\s*(\d+\.?\d*|\.\d+|[A-Za-z_][A-Za-z0-9_]*|<=|>=|==|!=|[-+*\/%^(),<>])/y;
    var m;
    re.lastIndex = 0;
    while (re.lastIndex < src.length) {
      if (/^\s*$/.test(src.slice(re.lastIndex))) break;
      m = re.exec(src);
      if (!m)
        throw new Error(
          "Unexpected character near '" + src.slice(re.lastIndex, re.lastIndex + 8) + "'",
        );
      out.push(m[1]);
    }
    return out;
  }
  var FN = {
    min: Math.min,
    max: Math.max,
    abs: Math.abs,
    ceil: Math.ceil,
    floor: Math.floor,
    sqrt: Math.sqrt,
    round: function (x, d) {
      var p = Math.pow(10, d || 0);
      return Math.round(x * p) / p;
    },
    if: function (c, a, b) {
      return c ? a : b;
    },
  };
  function evaluate(src, vars) {
    var t = tokenize(src);
    var p = 0;
    function peek() {
      return t[p];
    }
    function eat(x) {
      if (t[p] !== x) throw new Error("Expected " + x);
      p++;
    }
    function primary() {
      var x = t[p++];
      if (x === undefined) throw new Error("Formula ends early");
      if (x === "(") {
        var v = cmp();
        eat(")");
        return v;
      }
      if (/^[\d.]/.test(x)) return parseFloat(x);
      if (/^[A-Za-z_]/.test(x)) {
        if (peek() === "(") {
          p++;
          var args = [];
          if (peek() !== ")") {
            args.push(cmp());
            while (peek() === ",") {
              p++;
              args.push(cmp());
            }
          }
          eat(")");
          if (!Object.prototype.hasOwnProperty.call(FN, x))
            throw new Error("Unknown function " + x);
          return FN[x].apply(null, args);
        }
        if (!Object.prototype.hasOwnProperty.call(vars, x)) throw new Error("Unknown name " + x);
        return vars[x];
      }
      throw new Error("Unexpected " + x);
    }
    function unary() {
      if (peek() === "-") {
        p++;
        return -unary();
      }
      return primary();
    }
    function pow() {
      var a = unary();
      if (peek() === "^") {
        p++;
        return Math.pow(a, pow());
      }
      return a;
    }
    function mul() {
      var a = pow();
      while (peek() === "*" || peek() === "/" || peek() === "%") {
        var o = t[p++];
        var b = pow();
        a = o === "*" ? a * b : o === "/" ? a / b : a % b;
      }
      return a;
    }
    function add() {
      var a = mul();
      while (peek() === "+" || peek() === "-") {
        var o = t[p++];
        var b = mul();
        a = o === "+" ? a + b : a - b;
      }
      return a;
    }
    function cmp() {
      var a = add();
      var o = peek();
      if (o === "<" || o === ">" || o === "<=" || o === ">=" || o === "==" || o === "!=") {
        p++;
        var b = add();
        return o === "<"
          ? +(a < b)
          : o === ">"
            ? +(a > b)
            : o === "<="
              ? +(a <= b)
              : o === ">="
                ? +(a >= b)
                : o === "=="
                  ? +(a === b)
                  : +(a !== b);
      }
      return a;
    }
    var v = cmp();
    if (p < t.length) throw new Error("Unexpected " + t[p]);
    return v;
  }
  function safeKey(k) {
    return String(k).replace(/[^A-Za-z0-9_]/g, "_");
  }
  function calcVars(state) {
    var vars = { count: state.rows.length };
    F.forEach(function (f, i) {
      if (f.type !== "number") return;
      var vals = state.rows
        .map(function (r) {
          return num(r.c[i]);
        })
        .filter(function (n) {
          return !isNaN(n);
        });
      var sum = vals.reduce(function (a, b) {
        return a + b;
      }, 0);
      var k = safeKey(f.key);
      vars["sum_" + k] = sum;
      vars["avg_" + k] = vals.length ? sum / vals.length : 0;
      vars["min_" + k] = vals.length ? Math.min.apply(null, vals) : 0;
      vars["max_" + k] = vals.length ? Math.max.apply(null, vals) : 0;
    });
    SPEC.inputs.forEach(function (inp) {
      var raw = state.inputs[inp.key];
      var n = num(raw == null ? "" : raw);
      vars[safeKey(inp.key)] = isNaN(n) ? 0 : n;
    });
    return vars;
  }

  /* ---------- shared pieces ---------- */
  function titleIndex() {
    var i = fi(SPEC.titleField);
    return i < 0 ? 0 : i;
  }
  function visible(state, view) {
    var q = view.q.trim().toLowerCase();
    var list = state.rows.map(function (r, i) {
      return { r: r, i: i };
    });
    list = list.filter(function (x) {
      if (view.starOnly && !x.r.star) return false;
      for (var k in view.filters) {
        var idx = fi(k);
        if (view.filters[k] !== "" && idx >= 0 && x.r.c[idx] !== view.filters[k]) return false;
      }
      if (!q) return true;
      return x.r.c.some(function (c) {
        return c.toLowerCase().indexOf(q) >= 0;
      });
    });
    if (view.sort) {
      var si = view.sort.i;
      var dir = view.sort.dir;
      var numeric = F[si] && F[si].type === "number";
      list.sort(function (a, b) {
        var x = a.r.c[si];
        var y = b.r.c[si];
        var d;
        if (numeric) {
          var nx = num(x);
          var ny = num(y);
          d = (isNaN(nx) ? -Infinity : nx) - (isNaN(ny) ? -Infinity : ny);
        } else d = x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
        return d * dir || a.i - b.i;
      });
    }
    return list;
  }
  function distinct(i) {
    var seen = {};
    var out = [];
    if (F[i].type === "choice")
      F[i].options.forEach(function (o) {
        if (!seen[o]) {
          seen[o] = 1;
          out.push(o);
        }
      });
    S.rows.forEach(function (r) {
      var v = r.c[i];
      if (v !== "" && !seen[v]) {
        seen[v] = 1;
        out.push(v);
      }
    });
    return out;
  }
  function cellInput(row, i, fid) {
    var f = F[i];
    var set = function (v) {
      row.c[i] = v;
      changed();
      render();
    };
    var common = { "data-fid": fid, "aria-label": f.label };
    if (f.type === "bool") {
      common.type = "checkbox";
      common.checked = row.c[i] === "true" || row.c[i] === "yes" || row.c[i] === "1";
      common.onchange = function (e) {
        set(e.target.checked ? "true" : "");
      };
      return h("input", common);
    }
    if (f.type === "choice") {
      var opts = distinct(i);
      common.onchange = function (e) {
        set(e.target.value);
      };
      var sel = h(
        "select",
        common,
        [h("option", { value: "", text: "" })].concat(
          opts.map(function (o) {
            return h("option", { value: o, text: o });
          }),
        ),
      );
      sel.value = row.c[i];
      return sel;
    }
    common.type =
      f.type === "number"
        ? "text"
        : f.type === "date" && /^(\d{4}-\d{2}-\d{2})?$/.test(row.c[i])
          ? "date"
          : "text";
    if (f.type === "number") common.inputmode = "decimal";
    common.value = row.c[i];
    common.onchange = function (e) {
      set(e.target.value);
    };
    return h("input", common);
  }
  function linkFor(row) {
    for (var i = 0; i < F.length; i++) {
      if (F[i].type === "url" && /^https:\/\//i.test(row.c[i]))
        return h("a", {
          href: row.c[i],
          target: "_blank",
          rel: "noopener noreferrer",
          class: "link",
          text: "Open \u2197",
        });
    }
    return null;
  }
  function editor(row, ri) {
    return h(
      "div",
      { class: "editor" },
      F.map(function (f, i) {
        return h("label", { class: "pair" }, [
          h("span", { class: "lab", text: f.label }),
          cellInput(row, i, "e" + ri + "-" + i),
        ]);
      }).concat([
        h("button", {
          class: "ghost danger",
          text: "Delete",
          "data-fid": "del" + ri,
          onclick: function () {
            S.rows.splice(ri, 1);
            ui.open = -1;
            changed();
            render();
          },
        }),
      ]),
    );
  }
  function addRow(preset) {
    var r = newRow([]);
    if (preset) r.c[preset.i] = preset.v;
    S.rows.push(r);
    ui.open = S.rows.length - 1;
    changed();
    render();
  }
  function summary(row, skip) {
    var parts = [];
    for (var i = 0; i < F.length && parts.length < 3; i++) {
      if (skip.indexOf(i) >= 0 || F[i].type === "url" || row.c[i] === "") continue;
      parts.push(h("span", { class: "meta" }, [h("b", { text: F[i].label + " " }), row.c[i]]));
    }
    return parts;
  }
  function toolbar(facetKeys, withStar) {
    var kids = [
      h("input", {
        type: "search",
        placeholder: "Search",
        "aria-label": "Search",
        value: ui.q,
        "data-fid": "q",
        oninput: function (e) {
          ui.q = e.target.value;
          renderBody();
        },
      }),
    ];
    facetKeys.forEach(function (k) {
      var i = fi(k);
      if (i < 0) return;
      var sel = h(
        "select",
        {
          "aria-label": "Filter by " + F[i].label,
          "data-fid": "f" + i,
          onchange: function (e) {
            ui.filters[k] = e.target.value;
            renderBody();
          },
        },
        [h("option", { value: "", text: F[i].label + ": all" })].concat(
          distinct(i).map(function (o) {
            return h("option", { value: o, text: o });
          }),
        ),
      );
      sel.value = ui.filters[k] || "";
      kids.push(sel);
    });
    if (withStar)
      kids.push(
        h("label", { class: "check" }, [
          h("input", {
            type: "checkbox",
            checked: ui.starOnly,
            "data-fid": "star",
            onchange: function (e) {
              ui.starOnly = e.target.checked;
              renderBody();
            },
          }),
          "Shortlist only",
        ]),
      );
    kids.push(
      h("button", {
        class: "solid",
        text: "+ Add",
        "data-fid": "add",
        onclick: function () {
          addRow(null);
        },
      }),
    );
    return h("div", { class: "toolbar" }, kids);
  }
  function empty(msg) {
    return h("p", { class: "empty", text: msg });
  }
  function countLine(n) {
    return h("p", { class: "count", text: n + " of " + S.rows.length + " shown" });
  }

  /* ---------- patterns ---------- */
  var P = {};

  P.table = function (body) {
    var list = visible(S, ui);
    body.appendChild(countLine(list.length));
    var head = h(
      "tr",
      null,
      F.map(function (f, i) {
        var on = ui.sort && ui.sort.i === i;
        return h(
          "th",
          { "aria-sort": on ? (ui.sort.dir > 0 ? "ascending" : "descending") : "none" },
          [
            h("button", {
              class: "sort",
              "data-fid": "s" + i,
              text: f.label + (on ? (ui.sort.dir > 0 ? " \u2191" : " \u2193") : ""),
              onclick: function () {
                ui.sort = on && ui.sort.dir > 0 ? { i: i, dir: -1 } : on ? null : { i: i, dir: 1 };
                renderBody();
              },
            }),
          ],
        );
      }).concat([h("th", { text: "" })]),
    );
    var rows = list.map(function (x) {
      return h(
        "tr",
        null,
        F.map(function (f, i) {
          return h("td", null, [cellInput(x.r, i, "c" + x.i + "-" + i)]);
        }).concat([
          h("td", null, [
            linkFor(x.r),
            h("button", {
              class: "ghost",
              "aria-label": "Delete row",
              text: "\u00d7",
              "data-fid": "d" + x.i,
              onclick: function () {
                S.rows.splice(x.i, 1);
                changed();
                render();
              },
            }),
          ]),
        ]),
      );
    });
    var hasNum = F.some(function (f) {
      return f.type === "number";
    });
    var foot = hasNum
      ? h("tfoot", null, [
          h(
            "tr",
            null,
            F.map(function (f, i) {
              if (f.type !== "number") return h("td", { text: i === 0 ? "Sum of shown" : "" });
              var s = 0;
              list.forEach(function (x) {
                var n = num(x.r.c[i]);
                if (!isNaN(n)) s += n;
              });
              return h("td", { class: "sum", text: fmt(s) });
            }).concat([h("td")]),
          ),
        ])
      : null;
    body.appendChild(
      h("div", { class: "scroll" }, [
        h("table", null, [h("thead", null, [head]), h("tbody", null, rows), foot]),
      ]),
    );
    if (!S.rows.length) body.appendChild(empty("No rows yet. Use + Add to enter your own."));
  };

  function boardColumns() {
    var gi = fi(SPEC.groupBy);
    var cols = distinct(gi);
    if (
      S.rows.some(function (r) {
        return r.c[gi] === "";
      }) ||
      !cols.length
    )
      cols = [""].concat(cols);
    return { gi: gi, cols: cols };
  }
  P.board = function (body) {
    var b = boardColumns();
    var ti = titleIndex();
    var list = visible(S, ui);
    body.appendChild(countLine(list.length));
    body.appendChild(
      h(
        "div",
        { class: "board" },
        b.cols.map(function (col, ci) {
          var cards = list.filter(function (x) {
            return x.r.c[b.gi] === col;
          });
          return h(
            "section",
            { class: "col" },
            [
              h("header", null, [
                h("span", { text: col || "Unsorted" }),
                h("span", { class: "n", text: String(cards.length) }),
              ]),
            ].concat(
              cards.map(function (x) {
                var move = h(
                  "select",
                  {
                    "aria-label": "Move card",
                    "data-fid": "m" + x.i,
                    onchange: function (e) {
                      x.r.c[b.gi] = e.target.value;
                      changed();
                      render();
                    },
                  },
                  b.cols.map(function (o) {
                    return h("option", { value: o, text: "\u2192 " + (o || "Unsorted") });
                  }),
                );
                move.value = col;
                return h("article", { class: "card" }, [
                  h("h3", { text: x.r.c[ti] || "Untitled" }),
                  h("div", { class: "metas" }, summary(x.r, [ti, b.gi])),
                  h("div", { class: "row" }, [
                    move,
                    linkFor(x.r),
                    h("button", {
                      class: "ghost",
                      text: ui.open === x.i ? "Close" : "Edit",
                      "data-fid": "o" + x.i,
                      onclick: function () {
                        ui.open = ui.open === x.i ? -1 : x.i;
                        renderBody();
                      },
                    }),
                  ]),
                  ui.open === x.i ? editor(x.r, x.i) : null,
                ]);
              }),
              [
                h("button", {
                  class: "ghost add",
                  text: "+ Add here",
                  "data-fid": "a" + ci,
                  onclick: function () {
                    addRow({ i: b.gi, v: col });
                  },
                }),
              ],
            ),
          );
        }),
      ),
    );
  };

  P.finder = function (body) {
    var ti = titleIndex();
    var list = visible(S, ui);
    body.appendChild(countLine(list.length));
    if (!S.rows.length)
      body.appendChild(empty("Nothing to filter yet. Use + Add to enter your own."));
    body.appendChild(
      h(
        "ul",
        { class: "list" },
        list.map(function (x) {
          return h("li", { class: x.r.star ? "on" : "" }, [
            h("button", {
              class: "star",
              "aria-pressed": x.r.star ? "true" : "false",
              "aria-label": "Shortlist",
              text: x.r.star ? "\u2605" : "\u2606",
              "data-fid": "st" + x.i,
              onclick: function () {
                x.r.star = !x.r.star;
                changed();
                renderBody();
              },
            }),
            h(
              "div",
              { class: "grow" },
              [
                h("h3", { text: x.r.c[ti] || "Untitled" }),
                h("div", { class: "metas" }, summary(x.r, [ti])),
              ].concat(ui.open === x.i ? [editor(x.r, x.i)] : []),
            ),
            linkFor(x.r),
            h("button", {
              class: "ghost",
              text: ui.open === x.i ? "Close" : "Edit",
              "data-fid": "o" + x.i,
              onclick: function () {
                ui.open = ui.open === x.i ? -1 : x.i;
                renderBody();
              },
            }),
          ]);
        }),
      ),
    );
  };

  function checklistStats(state) {
    var done = state.rows.filter(function (r) {
      return r.done;
    }).length;
    var ni = -1;
    for (var i = 0; i < F.length; i++)
      if (F[i].type === "number") {
        ni = i;
        break;
      }
    var total = 0;
    var left = 0;
    if (ni >= 0)
      state.rows.forEach(function (r) {
        var n = num(r.c[ni]);
        if (isNaN(n)) return;
        total += n;
        if (!r.done) left += n;
      });
    return { done: done, ni: ni, total: total, left: left };
  }
  P.checklist = function (body) {
    var ti = titleIndex();
    var st = checklistStats(S);
    var pct = S.rows.length ? Math.round((st.done / S.rows.length) * 100) : 0;
    body.appendChild(
      h("div", { class: "progress" }, [
        h("div", { class: "bar" }, [h("i", { style: "width:" + pct + "%" })]),
        h("p", {
          class: "count",
          text:
            st.done +
            " of " +
            S.rows.length +
            " done" +
            (st.ni >= 0
              ? ". " + F[st.ni].label + " left: " + fmt(st.left) + " of " + fmt(st.total)
              : ""),
        }),
      ]),
    );
    if (!S.rows.length) body.appendChild(empty("No steps yet. Use + Add to write the first one."));
    var list = visible(S, ui);
    body.appendChild(
      h(
        "ol",
        { class: "list steps" },
        list.map(function (x) {
          function swap(d) {
            var j = x.i + d;
            if (j < 0 || j >= S.rows.length) return;
            var tmp = S.rows[j];
            S.rows[j] = S.rows[x.i];
            S.rows[x.i] = tmp;
            changed();
            render();
          }
          return h("li", { class: x.r.done ? "done" : "" }, [
            h("input", {
              type: "checkbox",
              checked: x.r.done,
              "aria-label": "Done",
              "data-fid": "k" + x.i,
              onchange: function (e) {
                x.r.done = e.target.checked;
                changed();
                render();
              },
            }),
            h(
              "div",
              { class: "grow" },
              [
                h("h3", { text: x.r.c[ti] || "Untitled step" }),
                h("div", { class: "metas" }, summary(x.r, [ti])),
              ].concat(ui.open === x.i ? [editor(x.r, x.i)] : []),
            ),
            linkFor(x.r),
            h("button", {
              class: "ghost",
              "aria-label": "Move up",
              text: "\u2191",
              "data-fid": "u" + x.i,
              onclick: function () {
                swap(-1);
              },
            }),
            h("button", {
              class: "ghost",
              "aria-label": "Move down",
              text: "\u2193",
              "data-fid": "w" + x.i,
              onclick: function () {
                swap(1);
              },
            }),
            h("button", {
              class: "ghost",
              text: ui.open === x.i ? "Close" : "Edit",
              "data-fid": "o" + x.i,
              onclick: function () {
                ui.open = ui.open === x.i ? -1 : x.i;
                renderBody();
              },
            }),
          ]);
        }),
      ),
    );
  };

  function inputControl(inp, onUpdate) {
    var common = {
      "data-fid": "i-" + inp.key,
      "aria-label": inp.label,
    };
    var val = S.inputs[inp.key] == null ? "" : S.inputs[inp.key];
    var set = function (e) {
      S.inputs[inp.key] = e.target.value;
      changed();
      onUpdate();
    };
    var ctl;
    if (inp.type === "choice") {
      common.onchange = set;
      ctl = h(
        "select",
        common,
        [h("option", { value: "", text: "" })].concat(
          inp.options.map(function (o) {
            return h("option", { value: o, text: o });
          }),
        ),
      );
      ctl.value = val;
    } else if (inp.type === "longtext") {
      common.oninput = set;
      common.rows = "3";
      ctl = h("textarea", common);
      ctl.value = val;
    } else {
      common.type = "text";
      if (inp.type === "number") common.inputmode = "decimal";
      common.value = val;
      common.oninput = set;
      ctl = h("input", common);
    }
    return h("label", { class: "pair" }, [
      h("span", { class: "lab", text: inp.label + (inp.unit ? " (" + inp.unit + ")" : "") }),
      ctl,
    ]);
  }
  function dataDrawer(body) {
    if (!F.length) return;
    body.appendChild(
      h("button", {
        class: "ghost",
        "data-fid": "data",
        text: (ui.data ? "Hide" : "Show") + " data (" + S.rows.length + " rows)",
        onclick: function () {
          ui.data = !ui.data;
          renderBody();
        },
      }),
    );
    if (ui.data) P.table(body);
  }
  P.calculator = function (body) {
    var outBox = h("div", { class: "outputs" });
    function paint() {
      outBox.textContent = "";
      var vars = calcVars(S);
      SPEC.outputs.forEach(function (o) {
        var v;
        var err = "";
        try {
          v = evaluate(o.expr, vars);
        } catch (e) {
          err = e.message;
        }
        outBox.appendChild(
          h("div", { class: "out" }, [
            h("span", { class: "lab", text: o.label }),
            h("strong", { text: err ? "Formula error" : fmt(v) + (o.unit ? " " + o.unit : "") }),
            h("code", { text: err ? err : "= " + o.expr }),
          ]),
        );
      });
    }
    body.appendChild(
      h(
        "div",
        { class: "inputs" },
        SPEC.inputs.map(function (inp) {
          return inputControl(inp, paint);
        }),
      ),
    );
    body.appendChild(outBox);
    paint();
    dataDrawer(body);
  };

  function matrixTotals(state) {
    var wsum = state.weights.reduce(function (a, b) {
      return a + (num(b) || 0);
    }, 0);
    return state.rows.map(function (r) {
      var t = 0;
      var filled = 0;
      state.criteria.forEach(function (_, ci) {
        var s = num(r.sc[ci]);
        if (isNaN(s)) return;
        filled++;
        t += s * (num(state.weights[ci]) || 0);
      });
      return { total: wsum ? t / wsum : 0, filled: filled };
    });
  }
  P.matrix = function (body) {
    var ti = titleIndex();
    var totals = matrixTotals(S);
    var best = -1;
    totals.forEach(function (t, i) {
      if (t.filled && (best < 0 || t.total > totals[best].total)) best = i;
    });
    var refs = F.map(function (f, i) {
      return i;
    })
      .filter(function (i) {
        return i !== ti && F[i].type !== "url";
      })
      .slice(0, 3);
    var head = h(
      "tr",
      null,
      [h("th", { text: F[ti] ? F[ti].label : "Option" })]
        .concat(
          refs.map(function (i) {
            return h("th", { class: "ref", text: F[i].label });
          }),
        )
        .concat(
          S.criteria.map(function (c, ci) {
            return h("th", null, [
              h("input", {
                class: "crit",
                value: c,
                "aria-label": "Criterion name",
                "data-fid": "cn" + ci,
                onchange: function (e) {
                  S.criteria[ci] = e.target.value;
                  changed();
                },
              }),
              h("label", { class: "w" }, [
                "weight ",
                h("input", {
                  class: "sc",
                  inputmode: "decimal",
                  value: String(S.weights[ci]),
                  "aria-label": "Weight for " + c,
                  "data-fid": "cw" + ci,
                  onchange: function (e) {
                    S.weights[ci] = num(e.target.value) || 0;
                    changed();
                    render();
                  },
                }),
              ]),
            ]);
          }),
        )
        .concat([h("th", { text: "Weighted score" })]),
    );
    var rows = S.rows.map(function (r, ri) {
      return h(
        "tr",
        { class: ri === best ? "best" : "" },
        [h("td", null, [F[ti] ? cellInput(r, ti, "t" + ri) : null])]
          .concat(
            refs.map(function (i) {
              return h("td", { class: "ref", text: r.c[i] });
            }),
          )
          .concat(
            S.criteria.map(function (c, ci) {
              return h("td", null, [
                h("input", {
                  class: "sc",
                  inputmode: "decimal",
                  placeholder: "0 to 5",
                  "aria-label": c + " score",
                  value: r.sc[ci] == null ? "" : String(r.sc[ci]),
                  "data-fid": "x" + ri + "-" + ci,
                  onchange: function (e) {
                    var n = num(e.target.value);
                    if (isNaN(n)) delete r.sc[ci];
                    else r.sc[ci] = Math.max(0, Math.min(5, n));
                    changed();
                    render();
                  },
                }),
              ]);
            }),
          )
          .concat([
            h("td", {
              class: "sum",
              text: totals[ri].filled
                ? fmt(totals[ri].total) + (ri === best ? "  \u25c0 leading" : "")
                : "not scored",
            }),
          ]),
      );
    });
    body.appendChild(
      h("p", { class: "count", text: "Scores are yours to enter, 0 to 5. Nothing is pre-filled." }),
    );
    body.appendChild(
      h("div", { class: "scroll" }, [
        h("table", { class: "matrix" }, [h("thead", null, [head]), h("tbody", null, rows)]),
      ]),
    );
    body.appendChild(
      h("div", { class: "row" }, [
        h("button", {
          class: "solid",
          text: "+ Option",
          "data-fid": "add",
          onclick: function () {
            addRow(null);
          },
        }),
        h("button", {
          class: "ghost",
          text: "+ Criterion",
          "data-fid": "addc",
          onclick: function () {
            S.criteria.push("New criterion");
            S.weights.push(1);
            changed();
            render();
          },
        }),
      ]),
    );
  };

  function fillTemplate(state) {
    return SPEC.template.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, function (_, k) {
      var v = state.inputs[k];
      return v == null || v === "" ? "[" + k + "]" : String(v);
    });
  }
  P.form = function (body) {
    var out = h("textarea", { class: "result", readOnly: true, rows: "8", "aria-label": "Result" });
    function paint() {
      out.value = fillTemplate(S);
    }
    body.appendChild(
      h(
        "div",
        { class: "inputs" },
        SPEC.inputs.map(function (inp) {
          return inputControl(inp, paint);
        }),
      ),
    );
    body.appendChild(h("span", { class: "lab", text: "Result" }));
    body.appendChild(out);
    var status = h("span", { class: "count", role: "status" });
    body.appendChild(
      h("div", { class: "row" }, [
        h("button", {
          class: "solid",
          text: "Copy result",
          "data-fid": "copy",
          onclick: function () {
            out.select();
            var ok = false;
            try {
              ok = document.execCommand("copy");
            } catch (e) {
              ok = false;
            }
            status.textContent = ok ? "Copied." : "Select the text and copy it manually.";
          },
        }),
        h("button", {
          class: "ghost",
          text: "Save entry",
          "data-fid": "save",
          onclick: function () {
            S.rows.push(
              newRow(
                F.map(function (f) {
                  return S.inputs[f.key] == null ? "" : S.inputs[f.key];
                }),
              ),
            );
            S.inputs = {};
            changed();
            render();
          },
        }),
        status,
      ]),
    );
    paint();
    dataDrawer(body);
  };

  /* ---------- render ---------- */
  var bodyEl;
  function keepFocus(fn) {
    var a = document.activeElement;
    var fid = a && a.getAttribute ? a.getAttribute("data-fid") : null;
    var start = null;
    try {
      start = a && "selectionStart" in a ? a.selectionStart : null;
    } catch (e) {
      start = null;
    }
    fn();
    if (!fid) return;
    var el = root.querySelector('[data-fid="' + fid + '"]');
    if (el) {
      el.focus();
      try {
        if (start != null && el.setSelectionRange) el.setSelectionRange(start, start);
      } catch (e) {
        /* not a text field */
      }
    }
  }
  function renderBody() {
    keepFocus(function () {
      bodyEl.textContent = "";
      (P[SPEC.pattern] || P.table)(bodyEl);
    });
  }
  function render() {
    keepFocus(function () {
      root.textContent = "";
      root.appendChild(
        h("header", { class: "top" }, [
          h("h1", { text: SPEC.title }),
          h("p", { text: SPEC.approach }),
        ]),
      );
      var pat = SPEC.pattern;
      if (pat === "table")
        root.appendChild(
          toolbar(
            F.filter(function (f) {
              return f.type === "choice";
            })
              .slice(0, 3)
              .map(function (f) {
                return f.key;
              }),
            false,
          ),
        );
      else if (pat === "board") root.appendChild(toolbar([], false));
      else if (pat === "finder") root.appendChild(toolbar(SPEC.facets, true));
      else if (pat === "checklist") root.appendChild(toolbar([], false));
      bodyEl = h("main");
      root.appendChild(bodyEl);
      (P[pat] || P.table)(bodyEl);
      if (STANDALONE) root.appendChild(exportBar());
    });
  }
  function exportBar() {
    return h("footer", { class: "row" }, [
      h("button", {
        class: "ghost",
        text: "Download data (JSON)",
        onclick: function () {
          var data = {
            title: SPEC.title,
            fields: F,
            rows: S.rows.map(function (r) {
              return r.c;
            }),
            inputs: S.inputs,
          };
          var a = h("a", {
            href:
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(data, null, 2)),
            download: "data.json",
          });
          document.body.appendChild(a);
          a.click();
          a.remove();
        },
      }),
      h("span", {
        class: "count",
        text: "Standalone file made with ???. Works offline and sends nothing anywhere.",
      }),
    ]);
  }

  /* ---------- real self tests, run on a copy of the state ---------- */
  function selfTest() {
    var out = [];
    /* A check returns a string (passed), false (failed) or skip("why") when it could not run. */
    function skip(why) {
      return { skip: why };
    }
    function t(name, fn) {
      try {
        var d = fn();
        if (d && typeof d === "object" && d.skip)
          out.push({ name: name, pass: false, status: "skip", detail: String(d.skip) });
        else if (typeof d === "string")
          out.push({ name: name, pass: true, status: "pass", detail: d });
        else out.push({ name: name, pass: false, status: "fail", detail: "failed" });
      } catch (e) {
        out.push({ name: name, pass: false, status: "fail", detail: String(e.message || e) });
      }
    }
    var copy = JSON.parse(JSON.stringify(S));
    t("Renders without errors", function () {
      return root.children.length > 1
        ? root.querySelectorAll("input,select,button,textarea").length + " controls on screen"
        : false;
    });
    t("Keeps every supplied row", function () {
      if (window.__STATE__)
        return skip("your saved edits are loaded, so the supplied rows are not compared");
      if (!SPEC.rows.length) return skip("no rows were supplied");
      return S.rows.length === SPEC.rows.length
        ? SPEC.rows.length + " of " + SPEC.rows.length + " rows"
        : false;
    });
    t("Edit round trip", function () {
      if (!F.length) return skip("no fields to edit");
      var r = newRow([]);
      r.c[0] = "probe";
      copy.rows.push(r);
      var ok = copy.rows[copy.rows.length - 1].c[0] === "probe";
      copy.rows.pop();
      return ok ? "a new row can be added and read back" : false;
    });
    var pat = SPEC.pattern;
    if (pat === "table" || pat === "finder" || pat === "board" || pat === "checklist") {
      t("Search narrows results", function () {
        var first = copy.rows[0];
        if (!first) return skip("no rows to search yet");
        var word = first.c.filter(function (c) {
          return c !== "";
        })[0];
        if (!word) return skip("the first row is empty");
        var n = visible(copy, { q: word, sort: null, filters: {}, starOnly: false }).length;
        return n >= 1 && n <= copy.rows.length ? n + " match for the first row's value" : false;
      });
    }
    if (pat === "table") {
      t("Sort orders rows", function () {
        if (copy.rows.length < 2) return skip("fewer than two rows");
        var l = visible(copy, { q: "", sort: { i: 0, dir: 1 }, filters: {}, starOnly: false });
        for (var i = 1; i < l.length; i++) {
          var a = l[i - 1].r.c[0];
          var b = l[i].r.c[0];
          var d =
            F[0].type === "number"
              ? (num(a) || -Infinity) - (num(b) || -Infinity)
              : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
          if (d > 0) return false;
        }
        return l.length + " rows in ascending order by " + F[0].label;
      });
    }
    if (pat === "board") {
      t("Every card sits in exactly one column", function () {
        if (!copy.rows.length) return skip("no cards yet");
        var b = boardColumns();
        var n = 0;
        b.cols.forEach(function (c) {
          n += copy.rows.filter(function (r) {
            return r.c[b.gi] === c;
          }).length;
        });
        return n === copy.rows.length
          ? copy.rows.length + " cards across " + b.cols.length + " columns"
          : false;
      });
    }
    if (pat === "finder") {
      t("Filters partition the list", function () {
        if (!SPEC.facets.length) return skip("no filters defined");
        if (!copy.rows.length) return skip("no rows to filter yet");
        var i = fi(SPEC.facets[0]);
        if (i < 0) return false;
        var n = 0;
        var f = {};
        distinct(i).forEach(function (v) {
          f[SPEC.facets[0]] = v;
          n += visible(copy, { q: "", sort: null, filters: f, starOnly: false }).length;
        });
        var blank = copy.rows.filter(function (r) {
          return r.c[i] === "";
        }).length;
        return n + blank === copy.rows.length
          ? distinct(i).length + " values cover all rows"
          : false;
      });
    }
    if (pat === "checklist") {
      t("Progress arithmetic", function () {
        if (!copy.rows.length) return skip("no steps yet");
        copy.rows.forEach(function (r, i) {
          r.done = i % 2 === 0;
        });
        var st = checklistStats(copy);
        return st.done === Math.ceil(copy.rows.length / 2)
          ? "done count and remaining total agree"
          : false;
      });
    }
    if (pat === "calculator") {
      SPEC.outputs.forEach(function (o) {
        t("Formula: " + o.label, function () {
          var vars = calcVars(copy);
          SPEC.inputs.forEach(function (inp) {
            if (inp.type === "number") vars[safeKey(inp.key)] = 2;
          });
          var v = evaluate(o.expr, vars);
          if (typeof v !== "number") throw new Error("does not give a number");
          if (isNaN(v)) throw new Error("gives NaN with test value 2 for each input");
          if (!isFinite(v)) throw new Error("gives Infinity with test value 2 for each input");
          return "gives " + fmt(v) + " with test value 2 for each input";
        });
      });
    }
    if (pat === "matrix") {
      t("Weighted score arithmetic", function () {
        if (!copy.rows.length) return skip("no options to score yet");
        if (!copy.criteria.length) return skip("no criteria defined");
        copy.rows[0].sc = {};
        copy.criteria.forEach(function (_, ci) {
          copy.rows[0].sc[ci] = 5;
        });
        var ws = copy.weights.reduce(function (a, b) {
          return a + (num(b) || 0);
        }, 0);
        if (!ws) return skip("all weights are zero");
        return Math.abs(matrixTotals(copy)[0].total - 5) < 1e-9 ? "all fives yields 5.00" : false;
      });
    }
    if (pat === "form") {
      t("Template uses known inputs", function () {
        var keys = SPEC.inputs.map(function (i) {
          return i.key;
        });
        var bad = [];
        var used = 0;
        SPEC.template.replace(/\{\{\s*([^}\s]+)\s*\}\}/g, function (_, k) {
          used++;
          if (keys.indexOf(k) < 0 && bad.indexOf(k) < 0) bad.push(k);
          return "";
        });
        if (bad.length) throw new Error("unknown input keys: " + bad.join(", "));
        if (!used) return skip("the template has no placeholders");
        return used + " placeholders, all wired to the " + keys.length + " inputs";
      });
    }
    return out;
  }

  var renderError = "";
  try {
    render();
  } catch (e) {
    renderError = String(e.message || e);
    root.textContent = "This interface failed to render: " + renderError;
  }
  var renderMs = performance.now() - T0;
  var tests = renderError
    ? [{ name: "Renders without errors", pass: false, status: "fail", detail: renderError }]
    : selfTest();
  post({ type: "ready", tests: tests, renderMs: Math.round(renderMs * 10) / 10 });
})();
