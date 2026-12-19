"use strict";

const { checked, indexVersion, models, providers } = modelSnapshot;
const element = (id) => document.getElementById(id);
const chart = element("chart");
const table = element("model-table");
const rows = element("model-rows");
const detail = element("point-detail");
const providerFilter = element("provider");
const search = element("model-search");
const metric = element("metric");
const trend = element("trend");
const inputTokens = element("input-tokens");
const outputTokens = element("output-tokens");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
let sortKey = "score";
let descending = true;
let selection = [];

const money = (value) => Number.isFinite(value) ? usd.format(value) : "—";
const formatDate = (value) => value ? date.format(new Date(`${value}T00:00:00Z`)) : "—";
const modelUrl = (model) => model.source ?? `https://artificialanalysis.ai/models/${model.slug}`;
const pricingUrl = (model) => model.pricing ?? providers[model.provider].pricing;

function html(tag, content) {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
}

function link(text, url) {
  const node = html("a", text);
  node.href = url;
  return node;
}

function svg(tag, attrs = {}, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.textContent = text;
  return node;
}

function symbol(provider, radius = 7) {
  const { color, shape } = providers[provider];
  const style = { fill: color, stroke: "#fff", "stroke-width": 1.1 };
  const r = radius;
  if (shape === "circle") return svg("circle", { ...style, r });
  if (shape === "square") return svg("rect", { ...style, x: -r, y: -r, width: 2 * r, height: 2 * r });
  const vertices = {
    diamond: `0,${-r} ${r},0 0,${r} ${-r},0`,
    triangle: `0,${-r} ${r},${r} ${-r},${r}`,
    hexagon: `${-r},0 ${-r / 2},${-r} ${r / 2},${-r} ${r},0 ${r / 2},${r} ${-r / 2},${r}`,
  };
  return svg("polygon", { ...style, points: vertices[shape] });
}

function showSelection(group) {
  selection = group.map((model) => model.slug);
  detail.replaceChildren();
  if (group.length === 0) {
    detail.textContent = "Select a point to see the model, reasoning setting and cost. All values are also listed in the table.";
  }
  for (const model of group) {
    const item = html("p", "");
    item.append(
      link(model.name, modelUrl(model)),
      ` · ${model.effort} · AA ${model.score} · ${money(model.output)} / 1M output · `,
      model.task == null ? "AA task cost unavailable · " : `${money(model.task)} / AA task · `,
      link("Pricing", pricingUrl(model)),
      model.note ? ` — ${model.note}` : "",
    );
    detail.append(item);
  }
  for (const node of chart.querySelectorAll(".point")) {
    const selected = node.dataset.models.split(" ").some((slug) => selection.includes(slug));
    node.classList.toggle("selected", selected);
    node.setAttribute("aria-pressed", selected);
  }
  for (const row of rows.children) row.classList.toggle("selected", selection.includes(row.dataset.model));
}

function drawTrend(points, yScale, minX, maxX) {
  if (points.length < 2 || minX === maxX) return;
  const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const meanX = average(points.map(({ logPrice }) => logPrice));
  const meanY = average(points.map(({ score }) => score));
  const covariance = average(points.map(({ logPrice, score }) => (logPrice - meanX) * (score - meanY)));
  const variance = average(points.map(({ logPrice }) => (logPrice - meanX) ** 2));
  const predict = (logPrice) => yScale(meanY + covariance / variance * (logPrice - meanX));
  chart.append(svg("line", {
    x1: points.find(({ logPrice }) => logPrice === minX).x, y1: predict(minX),
    x2: points.find(({ logPrice }) => logPrice === maxX).x, y2: predict(maxX),
    class: "trend", "clip-path": "url(#plot-area)",
  }));
}

function renderChart(visible) {
  const priceKey = metric.value;
  const priceLabel = priceKey === "output" ? "API output price / 1M tokens" : "AA Intelligence Index cost / task";
  chart.replaceChildren(
    svg("title", { id: "chart-title" }, `${priceLabel} vs. Intelligence Index`),
    svg("desc", { id: "chart-desc" }, "A logarithmic price axis and linear score axis. Select markers for details; the data table follows."),
  );

  const plotted = visible.filter((model) => Number.isFinite(model.score) && model[priceKey] > 0);
  if (plotted.length === 0) {
    chart.append(svg("text", { x: 440, y: 210, class: "axis-title", "text-anchor": "middle" }, "No plottable models match this view."));
    return;
  }

  const left = 58, right = 851, top = 25, bottom = 371;
  const logs = plotted.map((model) => Math.log10(model[priceKey]));
  const minX = Math.min(...logs), maxX = Math.max(...logs);
  const minLog = minX - Math.max(0.18, (maxX - minX) * 0.06);
  const maxLog = maxX + Math.max(0.18, (maxX - minX) * 0.06);
  const minScore = Math.min(20, Math.floor(Math.min(...plotted.map(({ score }) => score)) / 10) * 10);
  const maxScore = Math.max(70, Math.ceil((Math.max(...plotted.map(({ score }) => score)) + 1) / 10) * 10);
  const xScale = (logPrice) => left + (logPrice - minLog) / (maxLog - minLog) * (right - left);
  const yScale = (score) => bottom - (score - minScore) / (maxScore - minScore) * (bottom - top);
  const clip = svg("clipPath", { id: "plot-area" });
  clip.append(svg("rect", { x: left, y: top, width: right - left, height: bottom - top }));
  chart.append(clip);

  for (let score = minScore; score <= maxScore; score += 10) {
    const y = yScale(score);
    chart.append(
      svg("line", { x1: left, x2: right, y1: y, y2: y, class: "plot-grid" }),
      svg("text", { x: left - 8, y: y + 4, class: "axis-label", "text-anchor": "end" }, score),
    );
  }
  const tickFactors = maxLog - minLog < 0.8 ? [1, 1.5, 2, 3, 4, 5, 7.5] : [1, 2, 5];
  let lastTickX = -Infinity;
  for (let power = Math.floor(minLog); power <= Math.ceil(maxLog); power++) {
    for (const factor of tickFactors) {
      const value = factor * 10 ** power;
      const x = xScale(Math.log10(value));
      if (x < left || x > right || x - lastTickX < 58) continue;
      lastTickX = x;
      chart.append(
        svg("line", { x1: x, x2: x, y1: top, y2: bottom, class: "plot-grid" }),
        svg("text", { x, y: bottom + 18, class: "axis-label", "text-anchor": "middle" }, money(value)),
      );
    }
  }
  chart.append(
    svg("path", { d: `M ${left},${top} V ${bottom} H ${right}`, class: "plot-axis", fill: "none" }),
    svg("text", { x: left, y: 17, class: "axis-title" }, `AA Intelligence Index v${indexVersion}`),
    svg("text", { x: (left + right) / 2, y: 414, class: "axis-title", "text-anchor": "middle" }, `${priceLabel} (USD, log scale)`),
  );

  const points = plotted.map((model) => {
    const logPrice = Math.log10(model[priceKey]);
    return { ...model, logPrice, x: xScale(logPrice), y: yScale(model.score) };
  });
  if (trend.checked) drawTrend(points, yScale, minX, maxX);

  const locations = new Map();
  for (const point of points) {
    const key = `${point.x},${point.y}`;
    if (!locations.has(key)) locations.set(key, []);
    locations.get(key).push(point);
  }
  for (const group of locations.values()) {
    const [point, second] = group;
    const description = group.map((model) => model.name).join(" and ");
    const marker = svg("g", {
      class: "point", transform: `translate(${point.x} ${point.y})`, tabindex: 0, role: "button",
      "aria-label": `${description}, score ${point.score}, ${money(point[priceKey])}`,
      "aria-pressed": false, "data-models": group.map(({ slug }) => slug).join(" "),
    });
    marker.append(svg("title", {}, description), svg("circle", { r: 13, class: "point-ring" }));
    marker.append(symbol(point.provider, second ? 9 : 7));
    if (second) marker.append(symbol(second.provider, 4.2));
    marker.addEventListener("click", () => showSelection(group));
    marker.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      showSelection(group);
    });
    chart.append(marker);
  }

  if (priceKey === "output" && !providerFilter.value && !search.value.trim()) {
    for (const point of points.filter(({ label }) => label)) {
      const [dx, dy, anchor] = point.label;
      chart.append(svg("text", {
        x: point.x + dx, y: point.y + dy, class: "plot-label",
        fill: providers[point.provider].color, "text-anchor": anchor, "aria-hidden": true,
      }, point.name));
    }
  }
}

function estimate(model) {
  const input = inputTokens.valueAsNumber;
  const output = outputTokens.valueAsNumber;
  if (!inputTokens.validity.valid || !outputTokens.validity.valid
      || !Number.isFinite(model.input) || !Number.isFinite(model.output)) return NaN;
  return (input * model.input + output * model.output) / 1e6;
}

function priceCell(value, url) {
  const cell = html("td", money(value));
  if (url && Number.isFinite(value)) cell.replaceChildren(link(money(value), url));
  return cell;
}

function renderTable(visible) {
  for (const button of table.querySelectorAll("[data-sort]")) {
    button.querySelector("span")?.remove();
    const header = button.closest("th");
    header.removeAttribute("aria-sort");
    if (button.dataset.sort !== sortKey) continue;
    header.setAttribute("aria-sort", descending ? "descending" : "ascending");
    const arrow = html("span", descending ? " ↓" : " ↑");
    arrow.setAttribute("aria-hidden", "true");
    button.append(arrow);
  }

  const value = (model) => sortKey === "estimate" ? estimate(model) : model[sortKey];
  const sorted = [...visible].sort((a, b) => {
    const left = value(a), right = value(b);
    const leftMissing = left == null || Number.isNaN(left);
    const rightMissing = right == null || Number.isNaN(right);
    if (leftMissing || rightMissing) return Number(leftMissing) - Number(rightMissing);
    const comparison = typeof left === "string" ? left.localeCompare(right) : left - right;
    return comparison * (descending ? -1 : 1) || a.name.localeCompare(b.name);
  });

  rows.replaceChildren();
  for (const model of sorted) {
    const row = html("tr", "");
    row.dataset.model = model.slug;
    const name = html("th", "");
    name.scope = "row";
    name.append(link(model.name, modelUrl(model)));
    if (model.superseded) {
      const tag = html("span", "Superseded");
      tag.className = "tag";
      name.append(tag);
    }
    name.append(html("small", `${model.provider} · ${model.effort || `No AA v${indexVersion} result`}`));
    const pricing = pricingUrl(model);
    row.append(name, html("td", formatDate(model.released)), html("td", model.score ?? "—"),
      priceCell(model.input, pricing), priceCell(model.output, pricing),
      html("td", money(model.task)), html("td", money(estimate(model))));
    rows.append(row);
  }
  if (sorted.length === 0) {
    const row = html("tr", "");
    const cell = html("td", "No models match this filter.");
    cell.colSpan = 7;
    row.append(cell);
    rows.append(row);
  }
}

function visibleModels() {
  const query = search.value.toLowerCase().trim();
  return models.filter((model) => (!providerFilter.value || model.provider === providerFilter.value)
    && `${model.name} ${model.provider}`.toLowerCase().includes(query));
}

function render() {
  const visible = visibleModels();
  renderChart(visible);
  renderTable(visible);
  showSelection(visible.filter(({ slug }) => selection.includes(slug)));
}

for (const provider of Object.keys(providers)) {
  const option = html("option", provider);
  option.value = provider;
  providerFilter.append(option);
  const item = html("span", "");
  const icon = svg("svg", { viewBox: "-8 -8 16 16", "aria-hidden": true });
  icon.append(symbol(provider, 6));
  item.append(icon, provider);
  element("legend").append(item);
}

element("checked-date").dateTime = checked;
element("checked-date").textContent = formatDate(checked);
element("model-count").textContent = `${models.length} models`;
element("index-version").textContent = `AA Intelligence Index v${indexVersion}`;
for (const control of [providerFilter, search, metric, trend, inputTokens, outputTokens]) {
  control.addEventListener("input", render);
}
for (const button of table.querySelectorAll("[data-sort]")) {
  button.addEventListener("click", () => {
    const key = button.dataset.sort;
    descending = sortKey === key ? !descending : ["score", "released"].includes(key);
    sortKey = key;
    render();
  });
}
render();
element("interactive-compare").hidden = false;
