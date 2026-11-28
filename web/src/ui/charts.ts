import { AmalCurrency, OrderDto } from "../types.js";
import { formatMoney } from "../modules/workspaces.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, val);
  }
  return node;
}

export function buildRevenueBarChart(
  orders: ReadonlyArray<OrderDto>,
  currency: AmalCurrency
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "amal-chart-card";

  const title = document.createElement("h3");
  title.textContent = "Revenue by Payment Channel";
  wrapper.appendChild(title);

  const methods = ["TELEBIRR", "CBE_BIRR", "CHAPA", "BANK_TRANSFER", "CASH"] as const;
  const totals = methods.map((m) => ({
    label: m.replace("_", " "),
    amount: orders
      .filter((o) => o.paymentMethod === m && o.status !== "CANCELLED")
      .reduce((acc, o) => acc + o.totalEtb, 0)
  }));
  const maxVal = Math.max(...totals.map((t) => t.amount), 1);

  const svg = svgEl("svg", {
    viewBox: "0 0 500 180",
    role: "img",
    "aria-label": "Revenue breakdown by Ethiopian and bank payment channel",
    class: "amal-svg-chart"
  });

  const barWidth = 64;
  const gap = 28;
  const palette = ["#0c3b2e", "#166534", "#d4af37", "#1e3a8a", "#475569"];

  totals.forEach((item, idx) => {
    const x = 24 + idx * (barWidth + gap);
    const height = Math.max(8, Math.round((item.amount / maxVal) * 110));
    const y = 135 - height;

    const rect = svgEl("rect", {
      x: String(x),
      y: String(y),
      width: String(barWidth),
      height: String(height),
      rx: "6",
      fill: palette[idx] ?? "#166534"
    });
    svg.appendChild(rect);

    const lbl = svgEl("text", {
      x: String(x + barWidth / 2),
      y: "155",
      "text-anchor": "middle",
      "font-size": "10",
      fill: "#102a22"
    });
    lbl.textContent = item.label;
    svg.appendChild(lbl);

    const val = svgEl("text", {
      x: String(x + barWidth / 2),
      y: String(Math.max(12, y - 5)),
      "text-anchor": "middle",
      "font-size": "10",
      "font-weight": "700",
      fill: "#0c3b2e"
    });
    val.textContent = formatMoney(item.amount, currency);
    svg.appendChild(val);
  });

  wrapper.appendChild(svg);
  return wrapper;
}

export function buildOrderStatusChart(orders: ReadonlyArray<OrderDto>): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "amal-chart-card";

  const title = document.createElement("h3");
  title.textContent = "Fulfillment Pipeline Distribution";
  wrapper.appendChild(title);

  const buckets: Array<{ label: string; count: number; color: string }> = [
    {
      label: "Pending / Confirmed",
      count: orders.filter((o) => o.status === "PENDING" || o.status === "CONFIRMED").length,
      color: "#d97706"
    },
    {
      label: "Preparing / Ready / Delivery",
      count: orders.filter(
        (o) => o.status === "PREPARING" || o.status === "READY" || o.status === "OUT_FOR_DELIVERY"
      ).length,
      color: "#0284c7"
    },
    {
      label: "Completed",
      count: orders.filter((o) => o.status === "COMPLETED").length,
      color: "#166534"
    },
    {
      label: "Cancelled",
      count: orders.filter((o) => o.status === "CANCELLED").length,
      color: "#b91c1c"
    }
  ];

  const total = Math.max(
    buckets.reduce((acc, b) => acc + b.count, 0),
    1
  );

  const svg = svgEl("svg", {
    viewBox: "0 0 380 140",
    role: "img",
    "aria-label": "Order fulfillment status distribution",
    class: "amal-svg-chart"
  });

  const cx = 70;
  const cy = 70;
  const r = 46;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  if (orders.length === 0) {
    svg.appendChild(
      svgEl("circle", {
        cx: String(cx),
        cy: String(cy),
        r: String(r),
        fill: "none",
        stroke: "#dce5df",
        "stroke-width": "18"
      })
    );
  } else {
    buckets.forEach((b) => {
      if (b.count === 0) return;
      const segLen = (b.count / total) * circumference;
      svg.appendChild(
        svgEl("circle", {
          cx: String(cx),
          cy: String(cy),
          r: String(r),
          fill: "none",
          stroke: b.color,
          "stroke-width": "18",
          "stroke-dasharray": `${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}`,
          "stroke-dashoffset": String(-offset.toFixed(2)),
          transform: `rotate(-90 ${cx} ${cy})`
        })
      );
      offset += segLen;
    });
  }

  const centerText = svgEl("text", {
    x: String(cx),
    y: String(cy + 5),
    "text-anchor": "middle",
    "font-size": "15",
    "font-weight": "800",
    fill: "#0c3b2e"
  });
  centerText.textContent = String(orders.length);
  svg.appendChild(centerText);

  buckets.forEach((b, idx) => {
    const y = 28 + idx * 26;
    svg.appendChild(
      svgEl("rect", {
        x: "145",
        y: String(y - 10),
        width: "12",
        height: "12",
        rx: "3",
        fill: b.color
      })
    );
    const txt = svgEl("text", {
      x: "165",
      y: String(y),
      "font-size": "12",
      fill: "#102a22"
    });
    txt.textContent = `${b.label}: ${b.count}`;
    svg.appendChild(txt);
  });

  wrapper.appendChild(svg);
  return wrapper;
}
