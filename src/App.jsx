import { useState, useEffect, useRef, useCallback } from "react";
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, Legend, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis } from "recharts";

const CATEGORIES = [
  "食費（食料品）","食費（外食）","日用品","交通費","医療費",
  "衣服","娯楽","通信費","光熱費","教育費","交際費","その他"
];
const CAT_COLORS = {
  "食費（食料品）":"#ef4444","食費（外食）":"#f97316","日用品":"#eab308",
  "交通費":"#22c55e","医療費":"#14b8a6","衣服":"#3b82f6","娯楽":"#a855f7",
  "通信費":"#64748b","光熱費":"#ec4899","教育費":"#06b6d4","交際費":"#84cc16","その他":"#94a3b8"
};
const CAT_ICONS = {
  "食費（食料品）":"🛒","食費（外食）":"🍽️","日用品":"🧴","交通費":"🚃",
  "医療費":"💊","衣服":"👕","娯楽":"🎮","通信費":"📱","光熱費":"💡",
  "教育費":"📚","交際費":"🤝","その他":"📦"
};
const SOURCES = ["レシート","Amazon","Suica"];
const STORAGE_KEY = "kakeibo-dashboard-v2";
const BUDGET_KEY = "kakeibo-budgets-v2";

function load(key, fallback) { try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : fallback; } catch { return fallback; } }
function save(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }

function parseCSV(text) {
  const lines = text.trim().split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map(h => h.trim().replace(/"/g, ""));
  return lines.slice(1).map(line => {
    const vals = line.split(",").map(v => v.trim().replace(/"/g, ""));
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] || ""; });
    return obj;
  });
}

function normalizeEntry(row) {
  const dateKey = Object.keys(row).find(k => /日付|date/i.test(k)) || "";
  const storeKey = Object.keys(row).find(k => /店|store/i.test(k)) || "";
  const nameKey = Object.keys(row).find(k => /品目|商品|item|name/i.test(k)) || "";
  const catKey = Object.keys(row).find(k => /カテゴリ|cat/i.test(k)) || "";
  const priceKey = Object.keys(row).find(k => /金額|price|amount|合計/i.test(k)) || "";
  const srcKey = Object.keys(row).find(k => /データ元|source|元/i.test(k)) || "";
  const price = parseInt(String(row[priceKey] || "0").replace(/[^0-9-]/g, ""), 10) || 0;
  return {
    id: Date.now() + Math.random(),
    date: row[dateKey] || "",
    store: row[storeKey] || "",
    name: row[nameKey] || "",
    category: CATEGORIES.includes(row[catKey]) ? row[catKey] : "その他",
    price,
    source: row[srcKey] || "レシート"
  };
}

function getMonth(d) { return d ? d.slice(0, 7) : ""; }
function fmtYen(n) { return "¥" + (n || 0).toLocaleString(); }

// ─── AI Analysis ───
async function getAIAnalysis(entries, budgets, month, apiKey) {
  const monthEntries = entries.filter(e => getMonth(e.date) === month);
  const total = monthEntries.reduce((s, e) => s + e.price, 0);
  const byCat = {};
  monthEntries.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + e.price; });
  const prevMonth = month.slice(0, 5) + String(parseInt(month.slice(5, 7)) - 1).padStart(2, "0");
  const prevEntries = entries.filter(e => getMonth(e.date) === prevMonth);
  const prevTotal = prevEntries.reduce((s, e) => s + e.price, 0);
  const prevByCat = {};
  prevEntries.forEach(e => { prevByCat[e.category] = (prevByCat[e.category] || 0) + e.price; });

  let summary = `【${month}の家計データ】\n合計支出: ${total}円\n`;
  if (prevTotal > 0) summary += `前月合計: ${prevTotal}円（${total > prevTotal ? "増加" : "減少"}）\n`;
  summary += `\nカテゴリ別:\n`;
  Object.entries(byCat).sort((a, b) => b[1] - a[1]).forEach(([cat, amt]) => {
    const prev = prevByCat[cat] || 0;
    const budgetAmt = budgets[cat] || 0;
    summary += `- ${cat}: ${amt}円`;
    if (prev > 0) summary += `（前月: ${prev}円, ${amt > prev ? "+" : ""}${amt - prev}円）`;
    if (budgetAmt > 0) summary += `【予算${budgetAmt}円, ${amt > budgetAmt ? "超過" : "余裕あり"}】`;
    summary += `\n`;
  });

  const headers = { "Content-Type": "application/json" };
  if (apiKey) {
    headers["x-api-key"] = apiKey;
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [{
        role: "user",
        content: `あなたは家計アドバイザーです。以下の家計データを分析して、日本語で簡潔にアドバイスしてください。

${summary}

以下の3つのセクションで回答してください（各セクション2-3行程度）:
1. 📊 今月の概要（全体の傾向）
2. ⚠️ 注意ポイント（支出が多いカテゴリや前月からの変化）
3. 💡 節約のヒント（具体的で実行しやすいアドバイス）

回答はMarkdownではなくプレーンテキストで、絵文字は各セクションの見出しだけに使ってください。`
      }]
    })
  });
  const data = await response.json();
  return data.content?.map(i => i.text || "").join("\n") || "分析に失敗しました";
}

// ─── Components ───
const Tab = ({ active, onClick, icon, label }) => (
  <button onClick={onClick} style={{
    padding: "10px 14px", border: "none", borderRadius: "10px", cursor: "pointer",
    fontSize: "12px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px",
    background: active ? "rgba(13,148,136,0.15)" : "transparent",
    color: active ? "#0d9488" : "rgba(0,0,0,0.5)",
    transition: "all 0.25s", whiteSpace: "nowrap",
  }}>{icon} {label}</button>
);

function DataImport({ onImport }) {
  const fileRef = useRef();
  const [dragOver, setDragOver] = useState(false);

  const handleFile = useCallback((file) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result;
      const rows = parseCSV(text);
      const entries = rows.map(normalizeEntry).filter(e => e.date && e.price);
      if (entries.length > 0) onImport(entries);
    };
    reader.readAsText(file, "UTF-8");
  }, [onImport]);

  const handleDrop = useCallback((e) => {
    e.preventDefault(); setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  return (
    <div>
      <p style={{ color: "rgba(0,0,0,0.55)", fontSize: "13px", marginBottom: "12px", lineHeight: 1.6 }}>
        Coworkで作成したエクセルの統合ファイルや、Claude in Chromeで出力したCSVを取り込めます。
        CSV形式のファイルをドラッグ＆ドロップまたは選択してください。
      </p>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => fileRef.current?.click()}
        style={{
          border: `2px dashed ${dragOver ? "#0d9488" : "rgba(0,0,0,0.08)"}`,
          borderRadius: "14px", padding: "36px 20px", textAlign: "center",
          cursor: "pointer", transition: "all 0.3s",
          background: dragOver ? "rgba(13,148,136,0.06)" : "rgba(0,0,0,0.02)",
        }}
      >
        <input ref={fileRef} type="file" accept=".csv,.txt" onChange={(e) => e.target.files[0] && handleFile(e.target.files[0])} style={{ display: "none" }} />
        <div style={{ fontSize: "40px", marginBottom: "10px" }}>📂</div>
        <p style={{ color: "rgba(0,0,0,0.55)", fontSize: "14px", margin: 0, fontWeight: 500 }}>CSVファイルをドロップまたはクリックして選択</p>
      </div>
      <div style={{ marginTop: "16px", padding: "14px", background: "rgba(13,148,136,0.06)", borderRadius: "10px", border: "1px solid rgba(13,148,136,0.12)" }}>
        <p style={{ color: "#0d9488", fontSize: "12px", fontWeight: 600, margin: "0 0 6px" }}>💡 CSVのフォーマット</p>
        <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "11px", margin: 0, lineHeight: 1.6 }}>
          列：日付, 店名, 品目, カテゴリ, 金額（, データ元）<br />
          ※ Coworkの統合エクセルをCSV保存したものがそのまま使えます
        </p>
      </div>
    </div>
  );
}

function Overview({ entries, month, budgets }) {
  const me = entries.filter(e => getMonth(e.date) === month);
  const total = me.reduce((s, e) => s + e.price, 0);
  const totalBudget = Object.values(budgets).reduce((s, v) => s + v, 0);
  const byCat = {};
  me.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + e.price; });
  const pieData = Object.entries(byCat).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  const bySrc = {};
  me.forEach(e => { const s = SOURCES.includes(e.source) ? e.source : "レシート"; bySrc[s] = (bySrc[s] || 0) + e.price; });
  const srcData = Object.entries(bySrc).map(([name, value]) => ({ name, value }));
  const srcColors = { "レシート": "#0d9488", "Amazon": "#f97316", "Suica": "#3b82f6" };

  const prevM = month.slice(0, 5) + String(Math.max(1, parseInt(month.slice(5, 7)) - 1)).padStart(2, "0");
  const prevEntries = entries.filter(e => getMonth(e.date) === prevM);
  const prevTotal = prevEntries.reduce((s, e) => s + e.price, 0);
  const diff = prevTotal > 0 ? total - prevTotal : null;

  return (
    <div>
      {/* Hero stat */}
      <div style={{
        background: "linear-gradient(135deg, rgba(13,148,136,0.12), rgba(59,130,246,0.08))",
        borderRadius: "16px", padding: "24px", marginBottom: "16px",
        border: "1px solid rgba(13,148,136,0.15)", textAlign: "center"
      }}>
        <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "12px", margin: "0 0 4px" }}>{month} の合計支出</p>
        <p style={{ color: "#1a1a2e", fontSize: "36px", fontWeight: 800, margin: "0 0 6px", letterSpacing: "-1.5px" }}>{fmtYen(total)}</p>
        <div style={{ display: "flex", justifyContent: "center", gap: "16px", flexWrap: "wrap" }}>
          {diff !== null && (
            <span style={{ fontSize: "12px", color: diff > 0 ? "#ef4444" : "#22c55e", fontWeight: 600 }}>
              前月比 {diff > 0 ? "+" : ""}{fmtYen(diff)}
            </span>
          )}
          {totalBudget > 0 && (
            <span style={{ fontSize: "12px", color: total > totalBudget ? "#ef4444" : "#22c55e", fontWeight: 600 }}>
              予算 {fmtYen(totalBudget)}（{Math.round(total / totalBudget * 100)}%）
            </span>
          )}
        </div>
        <p style={{ color: "rgba(0,0,0,0.35)", fontSize: "11px", margin: "6px 0 0" }}>{me.length}件の支出</p>
      </div>

      {/* Charts row */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "16px" }}>
        <div style={{ background: "rgba(0,0,0,0.02)", borderRadius: "14px", padding: "16px", border: "1px solid rgba(0,0,0,0.06)" }}>
          <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "11px", fontWeight: 600, margin: "0 0 8px" }}>カテゴリ別</p>
          {pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height={160}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" innerRadius={35} outerRadius={65} dataKey="value" stroke="none">
                  {pieData.map((d, i) => <Cell key={i} fill={CAT_COLORS[d.name] || "#94a3b8"} />)}
                </Pie>
                <Tooltip formatter={(v) => fmtYen(v)} contentStyle={{ background: "#fff", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px", fontSize: "12px", color: "#1a1a2e", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }} />
              </PieChart>
            </ResponsiveContainer>
          ) : <p style={{ color: "rgba(0,0,0,0.3)", fontSize: "12px", textAlign: "center", padding: "40px 0" }}>データなし</p>}
        </div>
        <div style={{ background: "rgba(0,0,0,0.02)", borderRadius: "14px", padding: "16px", border: "1px solid rgba(0,0,0,0.06)" }}>
          <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "11px", fontWeight: 600, margin: "0 0 8px" }}>データ元別</p>
          {srcData.length > 0 ? (
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={srcData} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={60} tick={{ fill: "rgba(0,0,0,0.5)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(v) => fmtYen(v)} contentStyle={{ background: "#fff", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px", fontSize: "12px", color: "#1a1a2e", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }} />
                <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                  {srcData.map((d, i) => <Cell key={i} fill={srcColors[d.name] || "#94a3b8"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <p style={{ color: "rgba(0,0,0,0.3)", fontSize: "12px", textAlign: "center", padding: "40px 0" }}>データなし</p>}
        </div>
      </div>

      {/* Category breakdown */}
      <div style={{ background: "rgba(0,0,0,0.02)", borderRadius: "14px", padding: "16px", border: "1px solid rgba(0,0,0,0.06)" }}>
        <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "11px", fontWeight: 600, margin: "0 0 12px" }}>カテゴリ詳細</p>
        {pieData.map(({ name, value }) => {
          const pct = total > 0 ? Math.round(value / total * 100) : 0;
          const budget = budgets[name] || 0;
          const over = budget > 0 && value > budget;
          return (
            <div key={name} style={{ marginBottom: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "3px" }}>
                <span style={{ color: "rgba(0,0,0,0.65)", fontSize: "12px" }}>{CAT_ICONS[name]} {name}</span>
                <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
                  {budget > 0 && <span style={{ fontSize: "10px", color: over ? "#ef4444" : "rgba(0,0,0,0.35)" }}>/{fmtYen(budget)}</span>}
                  <span style={{ color: over ? "#ef4444" : "#fff", fontSize: "13px", fontWeight: 700 }}>{fmtYen(value)}</span>
                  <span style={{ color: "rgba(0,0,0,0.35)", fontSize: "10px", width: "30px", textAlign: "right" }}>{pct}%</span>
                </div>
              </div>
              <div style={{ height: "5px", background: "rgba(0,0,0,0.04)", borderRadius: "3px", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${Math.min(pct, 100)}%`, background: CAT_COLORS[name] || "#94a3b8", borderRadius: "3px", transition: "width 0.5s" }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Comparison({ entries, month }) {
  const months = [...new Set(entries.map(e => getMonth(e.date)))].sort();
  const currIdx = months.indexOf(month);
  const prevM = currIdx > 0 ? months[currIdx - 1] : null;
  const curr = entries.filter(e => getMonth(e.date) === month);
  const prev = prevM ? entries.filter(e => getMonth(e.date) === prevM) : [];
  const currByCat = {}; curr.forEach(e => { currByCat[e.category] = (currByCat[e.category] || 0) + e.price; });
  const prevByCat = {}; prev.forEach(e => { prevByCat[e.category] = (prevByCat[e.category] || 0) + e.price; });
  const allCats = [...new Set([...Object.keys(currByCat), ...Object.keys(prevByCat)])];
  const compData = allCats.map(cat => ({
    name: cat.replace(/[（(].+[）)]/, ""),
    今月: currByCat[cat] || 0,
    前月: prevByCat[cat] || 0,
    diff: (currByCat[cat] || 0) - (prevByCat[cat] || 0)
  })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  if (!prevM) return (
    <div style={{ textAlign: "center", padding: "40px 20px" }}>
      <div style={{ fontSize: "48px", marginBottom: "12px" }}>📊</div>
      <p style={{ color: "rgba(0,0,0,0.4)", fontSize: "14px" }}>2ヶ月分以上のデータがあると比較できます</p>
    </div>
  );

  return (
    <div>
      <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "12px", marginBottom: "12px" }}>{prevM} → {month} の変化</p>
      <div style={{ background: "rgba(0,0,0,0.02)", borderRadius: "14px", padding: "16px", border: "1px solid rgba(0,0,0,0.06)", marginBottom: "16px" }}>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={compData} margin={{ left: -10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="name" tick={{ fill: "rgba(0,0,0,0.5)", fontSize: 10 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: "rgba(0,0,0,0.35)", fontSize: 10 }} axisLine={false} tickLine={false} />
            <Tooltip formatter={(v) => fmtYen(v)} contentStyle={{ background: "#fff", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px", fontSize: "12px", color: "#1a1a2e", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }} />
            <Legend wrapperStyle={{ fontSize: "11px" }} />
            <Bar dataKey="前月" fill="rgba(0,0,0,0.1)" radius={[4, 4, 0, 0]} />
            <Bar dataKey="今月" fill="#0d9488" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {compData.map(d => (
        <div key={d.name} style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "10px 12px", background: "rgba(0,0,0,0.02)", borderRadius: "8px", marginBottom: "6px",
          border: "1px solid rgba(0,0,0,0.04)"
        }}>
          <span style={{ color: "rgba(0,0,0,0.65)", fontSize: "12px" }}>{d.name}</span>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span style={{ color: "rgba(0,0,0,0.35)", fontSize: "11px" }}>{fmtYen(d.前月)}</span>
            <span style={{ color: "#1a1a2e", fontSize: "12px" }}>→</span>
            <span style={{ color: "#1a1a2e", fontSize: "12px", fontWeight: 600 }}>{fmtYen(d.今月)}</span>
            <span style={{
              fontSize: "11px", fontWeight: 700, padding: "2px 8px", borderRadius: "6px",
              background: d.diff > 0 ? "rgba(239,68,68,0.12)" : d.diff < 0 ? "rgba(34,197,94,0.12)" : "rgba(0,0,0,0.04)",
              color: d.diff > 0 ? "#ef4444" : d.diff < 0 ? "#22c55e" : "rgba(0,0,0,0.4)"
            }}>
              {d.diff > 0 ? "+" : ""}{fmtYen(d.diff)}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Trends({ entries }) {
  const months = [...new Set(entries.map(e => getMonth(e.date)))].sort();
  const trendData = months.map(m => {
    const me = entries.filter(e => getMonth(e.date) === m);
    const obj = { month: m.slice(2) };
    obj["合計"] = me.reduce((s, e) => s + e.price, 0);
    CATEGORIES.forEach(cat => {
      const t = me.filter(e => e.category === cat).reduce((s, e) => s + e.price, 0);
      if (t > 0) obj[cat] = t;
    });
    return obj;
  });
  const activeCats = CATEGORIES.filter(cat => trendData.some(d => d[cat]));

  if (months.length < 2) return (
    <div style={{ textAlign: "center", padding: "40px 20px" }}>
      <div style={{ fontSize: "48px", marginBottom: "12px" }}>📈</div>
      <p style={{ color: "rgba(0,0,0,0.4)", fontSize: "14px" }}>2ヶ月分以上のデータがあるとトレンドが見れます</p>
    </div>
  );

  return (
    <div>
      <div style={{ background: "rgba(0,0,0,0.02)", borderRadius: "14px", padding: "16px", border: "1px solid rgba(0,0,0,0.06)", marginBottom: "16px" }}>
        <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "11px", fontWeight: 600, margin: "0 0 8px" }}>月別合計推移</p>
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={trendData}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="month" tick={{ fill: "rgba(0,0,0,0.5)", fontSize: 10 }} axisLine={false} />
            <YAxis tick={{ fill: "rgba(0,0,0,0.35)", fontSize: 10 }} axisLine={false} />
            <Tooltip formatter={(v) => fmtYen(v)} contentStyle={{ background: "#fff", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px", fontSize: "12px", color: "#1a1a2e", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }} />
            <Line type="monotone" dataKey="合計" stroke="#0d9488" strokeWidth={3} dot={{ r: 4, fill: "#0d9488" }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div style={{ background: "rgba(0,0,0,0.02)", borderRadius: "14px", padding: "16px", border: "1px solid rgba(0,0,0,0.06)" }}>
        <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "11px", fontWeight: 600, margin: "0 0 8px" }}>カテゴリ別推移</p>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={trendData}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.06)" />
            <XAxis dataKey="month" tick={{ fill: "rgba(0,0,0,0.5)", fontSize: 10 }} axisLine={false} />
            <YAxis tick={{ fill: "rgba(0,0,0,0.35)", fontSize: 10 }} axisLine={false} />
            <Tooltip formatter={(v) => fmtYen(v)} contentStyle={{ background: "#fff", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px", fontSize: "12px", color: "#1a1a2e", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }} />
            {activeCats.map(cat => (
              <Bar key={cat} dataKey={cat} stackId="a" fill={CAT_COLORS[cat]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "10px" }}>
          {activeCats.map(cat => (
            <span key={cat} style={{ fontSize: "10px", color: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", gap: "3px" }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: CAT_COLORS[cat], display: "inline-block" }} />
              {cat.replace(/[（(].+[）)]/, "")}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function BudgetSetting({ budgets, setBudgets }) {
  const [editing, setEditing] = useState(null);
  const [val, setVal] = useState("");
  const total = Object.values(budgets).reduce((s, v) => s + v, 0);

  return (
    <div>
      <div style={{
        background: "linear-gradient(135deg, rgba(234,179,8,0.1), rgba(249,115,22,0.08))",
        borderRadius: "14px", padding: "20px", marginBottom: "16px",
        border: "1px solid rgba(234,179,8,0.15)", textAlign: "center"
      }}>
        <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "12px", margin: "0 0 4px" }}>月間予算 合計</p>
        <p style={{ color: "#1a1a2e", fontSize: "28px", fontWeight: 800, margin: 0 }}>{fmtYen(total)}</p>
      </div>
      {CATEGORIES.map(cat => (
        <div key={cat} style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "10px 12px", background: "rgba(0,0,0,0.02)", borderRadius: "8px",
          marginBottom: "6px", border: "1px solid rgba(0,0,0,0.04)"
        }}>
          <span style={{ color: "rgba(0,0,0,0.65)", fontSize: "12px" }}>{CAT_ICONS[cat]} {cat}</span>
          {editing === cat ? (
            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <input type="number" value={val} onChange={(e) => setVal(e.target.value)}
                style={{ width: "80px", padding: "4px 8px", background: "rgba(0,0,0,0.05)", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "6px", color: "#1a1a2e", fontSize: "12px", outline: "none" }}
                autoFocus onKeyDown={(e) => { if (e.key === "Enter") { setBudgets({ ...budgets, [cat]: parseInt(val) || 0 }); setEditing(null); } }}
              />
              <button onClick={() => { setBudgets({ ...budgets, [cat]: parseInt(val) || 0 }); setEditing(null); }}
                style={{ padding: "4px 10px", background: "rgba(13,148,136,0.2)", border: "none", borderRadius: "6px", color: "#0d9488", fontSize: "11px", cursor: "pointer", fontWeight: 600 }}>OK</button>
            </div>
          ) : (
            <button onClick={() => { setVal(String(budgets[cat] || "")); setEditing(cat); }}
              style={{ padding: "4px 12px", background: budgets[cat] ? "rgba(0,0,0,0.04)" : "rgba(0,0,0,0.02)", border: "1px solid rgba(0,0,0,0.05)", borderRadius: "6px", color: budgets[cat] ? "#fff" : "rgba(0,0,0,0.3)", fontSize: "12px", cursor: "pointer", fontWeight: 500 }}>
              {budgets[cat] ? fmtYen(budgets[cat]) : "設定する"}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function AIAdvice({ entries, budgets, month }) {
  const [analysis, setAnalysis] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiKey, setApiKey] = useState(() => { try { return localStorage.getItem("kakeibo-api-key") || ""; } catch { return ""; } });
  const [showKeyInput, setShowKeyInput] = useState(!apiKey);
  const me = entries.filter(e => getMonth(e.date) === month);

  const saveKey = (key) => {
    setApiKey(key);
    try { localStorage.setItem("kakeibo-api-key", key); } catch {}
  };

  const run = async () => {
    if (me.length === 0 || !apiKey) return;
    setLoading(true);
    try {
      const result = await getAIAnalysis(entries, budgets, month, apiKey);
      setAnalysis(result);
    } catch (e) {
      setAnalysis("分析の取得に失敗しました: " + e.message);
    }
    setLoading(false);
  };

  if (me.length === 0) return (
    <div style={{ textAlign: "center", padding: "40px 20px" }}>
      <div style={{ fontSize: "48px", marginBottom: "12px" }}>🤖</div>
      <p style={{ color: "rgba(0,0,0,0.4)", fontSize: "14px" }}>データを取り込むとAI分析が利用できます</p>
    </div>
  );

  return (
    <div>
      {/* API Key setting */}
      <div style={{
        background: "rgba(0,0,0,0.02)", borderRadius: "12px", padding: "14px",
        border: "1px solid rgba(0,0,0,0.06)", marginBottom: "16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: showKeyInput ? "10px" : 0 }}>
          <span style={{ fontSize: "12px", color: "rgba(0,0,0,0.5)" }}>
            🔑 APIキー: {apiKey ? "設定済み ✓" : "未設定"}
          </span>
          <button onClick={() => setShowKeyInput(!showKeyInput)} style={{
            background: "none", border: "none", color: "#0d9488",
            fontSize: "11px", cursor: "pointer", fontWeight: 600
          }}>{showKeyInput ? "閉じる" : "変更"}</button>
        </div>
        {showKeyInput && (
          <div>
            <input
              type="password" value={apiKey} onChange={(e) => saveKey(e.target.value)}
              placeholder="sk-ant-... (Claude APIキー)"
              style={{
                width: "100%", padding: "8px 12px", background: "#fff",
                border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px",
                color: "#1a1a2e", fontSize: "12px", outline: "none"
              }}
            />
            <p style={{ color: "rgba(0,0,0,0.35)", fontSize: "10px", margin: "6px 0 0", lineHeight: 1.5 }}>
              APIキーはブラウザに保存され、分析時にAnthropicのサーバーに直接送信されます。
              取得方法: console.anthropic.com → API Keys
            </p>
          </div>
        )}
      </div>

      {!analysis && !loading && (
        <div style={{ textAlign: "center", padding: "20px" }}>
          <p style={{ color: "rgba(0,0,0,0.5)", fontSize: "13px", marginBottom: "16px" }}>
            {month}の家計データ（{me.length}件）をAIが分析して、節約アドバイスや注意点を提案します
          </p>
          <button onClick={run} disabled={!apiKey} style={{
            padding: "14px 32px", border: "none", borderRadius: "12px",
            background: apiKey ? "linear-gradient(135deg, #0d9488, #3b82f6)" : "rgba(0,0,0,0.1)",
            color: apiKey ? "#fff" : "rgba(0,0,0,0.3)",
            fontSize: "15px", fontWeight: 700, cursor: apiKey ? "pointer" : "default",
            boxShadow: apiKey ? "0 4px 20px rgba(13,148,136,0.3)" : "none"
          }}>{apiKey ? "🤖 AIに分析してもらう" : "🔑 APIキーを入力してください"}</button>
        </div>
      )}
      {loading && (
        <div style={{ textAlign: "center", padding: "30px" }}>
          <div style={{ width: "36px", height: "36px", border: "3px solid rgba(13,148,136,0.2)", borderTopColor: "#0d9488", borderRadius: "50%", animation: "spin 1s linear infinite", margin: "0 auto 12px" }} />
          <p style={{ color: "#0d9488", fontSize: "13px" }}>分析中...</p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}
      {analysis && (
        <div style={{
          background: "rgba(13,148,136,0.05)", borderRadius: "14px", padding: "20px",
          border: "1px solid rgba(13,148,136,0.12)", whiteSpace: "pre-wrap",
          color: "rgba(0,0,0,0.75)", fontSize: "13px", lineHeight: 1.8
        }}>
          {analysis}
          <div style={{ marginTop: "16px", textAlign: "right" }}>
            <button onClick={run} style={{
              padding: "8px 16px", border: "1px solid rgba(13,148,136,0.3)",
              borderRadius: "8px", background: "transparent", color: "#0d9488",
              fontSize: "12px", cursor: "pointer", fontWeight: 500
            }}>🔄 再分析</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main App ───
export default function App() {
  const [entries, setEntries] = useState(() => load(STORAGE_KEY, []));
  const [budgets, setBudgets] = useState(() => load(BUDGET_KEY, {}));
  const [tab, setTab] = useState("overview");
  const [month, setMonth] = useState("");

  const months = [...new Set(entries.map(e => getMonth(e.date)))].filter(Boolean).sort().reverse();
  useEffect(() => { if (months.length > 0 && !month) setMonth(months[0]); }, [months.length]);
  useEffect(() => { save(STORAGE_KEY, entries); }, [entries]);
  useEffect(() => { save(BUDGET_KEY, budgets); }, [budgets]);

  const handleImport = (newEntries) => {
    setEntries(prev => {
      const existingKeys = new Set(prev.map(e => `${e.date}_${e.name}_${e.price}`));
      const unique = newEntries.filter(e => !existingKeys.has(`${e.date}_${e.name}_${e.price}`));
      return [...prev, ...unique];
    });
  };

  const clearData = () => { if (confirm("すべてのデータを削除しますか？")) { setEntries([]); setMonth(""); } };

  return (
    <div style={{ minHeight: "100vh", background: "#ffffff", fontFamily: "'Noto Sans JP', 'Hiragino Sans', sans-serif" }}>
      <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;600;700;800&display=swap" rel="stylesheet" />

      {/* Header */}
      <div style={{
        background: "linear-gradient(180deg, rgba(13,148,136,0.08) 0%, transparent 100%)",
        borderBottom: "1px solid rgba(0,0,0,0.04)", padding: "16px 20px 12px"
      }}>
        <div style={{ maxWidth: "540px", margin: "0 auto" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span style={{ fontSize: "24px" }}>📊</span>
              <div>
                <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 800, color: "#1a1a2e", letterSpacing: "-0.5px" }}>家計簿ダッシュボード</h1>
                <p style={{ margin: 0, fontSize: "10px", color: "rgba(0,0,0,0.35)" }}>{entries.length}件のデータ</p>
              </div>
            </div>
            {months.length > 0 && (
              <select value={month} onChange={(e) => setMonth(e.target.value)}
                style={{ padding: "6px 10px", background: "rgba(0,0,0,0.06)", border: "1px solid rgba(0,0,0,0.08)", borderRadius: "8px", color: "#1a1a2e", fontSize: "12px", outline: "none" }}>
                {months.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            )}
          </div>
          <div style={{ display: "flex", gap: "4px", overflowX: "auto", paddingBottom: "4px" }}>
            <Tab active={tab === "overview"} onClick={() => setTab("overview")} icon="📋" label="概要" />
            <Tab active={tab === "compare"} onClick={() => setTab("compare")} icon="🔄" label="比較" />
            <Tab active={tab === "trends"} onClick={() => setTab("trends")} icon="📈" label="推移" />
            <Tab active={tab === "budget"} onClick={() => setTab("budget")} icon="🎯" label="予算" />
            <Tab active={tab === "ai"} onClick={() => setTab("ai")} icon="🤖" label="AI分析" />
            <Tab active={tab === "import"} onClick={() => setTab("import")} icon="📂" label="取込" />
          </div>
        </div>
      </div>

      {/* Content */}
      <div style={{ maxWidth: "540px", margin: "0 auto", padding: "16px 20px 80px" }}>
        {tab === "overview" && <Overview entries={entries} month={month} budgets={budgets} />}
        {tab === "compare" && <Comparison entries={entries} month={month} />}
        {tab === "trends" && <Trends entries={entries} />}
        {tab === "budget" && <BudgetSetting budgets={budgets} setBudgets={setBudgets} />}
        {tab === "ai" && <AIAdvice entries={entries} budgets={budgets} month={month} />}
        {tab === "import" && <DataImport onImport={handleImport} />}
      </div>

      {/* Footer */}
      {entries.length > 0 && (
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: "rgba(255,255,255,0.95)", borderTop: "1px solid rgba(0,0,0,0.06)", padding: "10px 20px", textAlign: "center", backdropFilter: "blur(10px)" }}>
          <button onClick={clearData} style={{ background: "none", border: "none", color: "rgba(0,0,0,0.25)", fontSize: "11px", cursor: "pointer" }}>
            データをリセット
          </button>
        </div>
      )}
    </div>
  );
}
