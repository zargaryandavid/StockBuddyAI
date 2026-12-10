import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sensor test",
  robots: { index: false, follow: false },
};

// A test drawing: three steps of a red filter over the camera and a widening white reflector.
const DRAWING = `<svg role="img" aria-label="Camera 100% covered plus stepped reflector over wide screen" style="width:100%;height:auto;max-width:820px" viewBox="0 0 820 340" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">
  <rect width="820" height="340" fill="#f8fafc" rx="12"/>
  <text x="410" y="34" font-size="18" font-weight="bold" text-anchor="middle" fill="#0f172a">Camera 100% Covered + Stepped Reflector Over Wide Screen</text>

  <!-- PANEL 1: STEP 1 -->
  <g transform="translate(45, 65)">
    <text x="105" y="0" font-size="14" font-weight="bold" text-anchor="middle" fill="#334155">Step 1 (Low Light)</text>
    <!-- Phone Top Bezel & Camera -->
    <rect x="0" y="15" width="210" height="45" fill="#1e293b" rx="4"/>
    <circle cx="45" cy="37" r="14" fill="#000000" stroke="#475569" stroke-width="2"/>
    <!-- White Screen Area -->
    <rect x="0" y="60" width="210" height="120" fill="#ffffff" stroke="#94a3b8" stroke-width="2"/>
    <text x="105" y="160" font-size="11" fill="#64748b" text-anchor="middle">WHITE SCREEN (60mm)</text>
    <!-- Red Gel 100% Over Camera -->
    <rect x="10" y="15" width="70" height="45" fill="#dc2626" fill-opacity="0.85"/>
    <!-- White Reflector Flap (Narrow: 12mm) -->
    <rect x="10" y="60" width="42" height="55" fill="#cbd5e1" stroke="#475569" stroke-width="1.5"/>
    <text x="31" y="92" font-size="10" font-weight="bold" fill="#0f172a" text-anchor="middle">Step 1</text>
  </g>

  <!-- PANEL 2: STEP 2 -->
  <g transform="translate(305, 65)">
    <text x="105" y="0" font-size="14" font-weight="bold" text-anchor="middle" fill="#334155">Step 2 (Medium Light)</text>
    <!-- Phone Top Bezel & Camera -->
    <rect x="0" y="15" width="210" height="45" fill="#1e293b" rx="4"/>
    <circle cx="45" cy="37" r="14" fill="#000000" stroke="#475569" stroke-width="2"/>
    <!-- White Screen Area -->
    <rect x="0" y="60" width="210" height="120" fill="#ffffff" stroke="#94a3b8" stroke-width="2"/>
    <text x="105" y="160" font-size="11" fill="#64748b" text-anchor="middle">WHITE SCREEN (60mm)</text>
    <!-- Red Gel 100% Over Camera -->
    <rect x="10" y="15" width="70" height="45" fill="#dc2626" fill-opacity="0.85"/>
    <!-- White Reflector Flap (Medium: 30mm) -->
    <rect x="10" y="60" width="110" height="55" fill="#cbd5e1" stroke="#475569" stroke-width="1.5"/>
    <text x="65" y="92" font-size="10" font-weight="bold" fill="#0f172a" text-anchor="middle">Step 2 (Wider Flap)</text>
  </g>

  <!-- PANEL 3: STEP 3 -->
  <g transform="translate(565, 65)">
    <text x="105" y="0" font-size="14" font-weight="bold" text-anchor="middle" fill="#334155">Step 3 (High Light)</text>
    <!-- Phone Top Bezel & Camera -->
    <rect x="0" y="15" width="210" height="45" fill="#1e293b" rx="4"/>
    <circle cx="45" cy="37" r="14" fill="#000000" stroke="#475569" stroke-width="2"/>
    <!-- White Screen Area -->
    <rect x="0" y="60" width="210" height="120" fill="#ffffff" stroke="#94a3b8" stroke-width="2"/>
    <text x="105" y="160" font-size="11" fill="#64748b" text-anchor="middle">WHITE SCREEN (60mm)</text>
    <!-- Red Gel 100% Over Camera -->
    <rect x="10" y="15" width="70" height="45" fill="#dc2626" fill-opacity="0.85"/>
    <!-- White Reflector Flap (Wide: 55mm) -->
    <rect x="10" y="60" width="185" height="55" fill="#cbd5e1" stroke="#475569" stroke-width="1.5"/>
    <text x="102" y="92" font-size="10" font-weight="bold" fill="#0f172a" text-anchor="middle">Step 3 (Full Width Flap)</text>
  </g>

  <!-- Legend / Explanation -->
  <rect x="45" y="265" width="730" height="52" rx="6" fill="#e2e8f0"/>
  <text x="410" y="287" font-size="12" font-weight="bold" fill="#0f172a" text-anchor="middle">Red Filter = Always covers the black camera 100% (sets the color group)</text>
  <text x="410" y="305" font-size="12" fill="#334155" text-anchor="middle">Grey Flap = White paper tab that widens across the screen (bounces more light into the camera)</text>
</svg>`;

export default function TestPage() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "24px 16px", background: "#fff" }}>
      <div style={{ width: "100%", maxWidth: 820 }} dangerouslySetInnerHTML={{ __html: DRAWING }} />
    </main>
  );
}
