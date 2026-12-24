/**
 * Deterministic offline verification matrix SVG for 80mm thermal / A4 receipts.
 * Note: For cryptographically scannable ISO 18004 QR codes, the backend PDF asks
 * the backend dev to emit real HMAC-SHA256 QR bytes (no external API leak!).
 */
export function ReceiptVerifyStamp({ code, size = 68 }: { code: string; size?: number }) {
  const n = 17;
  const cells: Array<{ x: number; y: number }> = [];

  // Deterministic hash stream from voucher number
  let h = 2166136261;
  for (let i = 0; i < code.length; i += 1) {
    h ^= code.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }

  const inFinder = (x: number, y: number) =>
    (x < 6 && y < 6) || (x >= n - 6 && y < 6) || (x < 6 && y >= n - 6);

  const finderOn = (x: number, y: number) => {
    const lx = x >= n - 6 ? x - (n - 6) : x;
    const ly = y >= n - 6 ? y - (n - 6) : y;
    if (lx === 5 || ly === 5) return false;
    return lx === 0 || lx === 4 || ly === 0 || ly === 4 || (lx === 2 && ly === 2);
  };

  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (inFinder(x, y)) {
        if (finderOn(x, y)) cells.push({ x, y });
      } else {
        h ^= (x * 73856093) ^ (y * 19349663);
        h = Math.imul(h, 16777619);
        if ((h >>> 0) % 2 === 0) cells.push({ x, y });
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${n + 2} ${n + 2}`}
      shapeRendering="crispEdges"
      aria-label={`Verification code ${code}`}
    >
      <rect width={n + 2} height={n + 2} fill="#FFFFFF" />
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x + 1} y={c.y + 1} width="1" height="1" fill="#000000" />
      ))}
    </svg>
  );
}
