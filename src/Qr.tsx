import { useMemo } from "react";
import { encode } from "uqr";

/** A link as a picture, for the phone that lies next to the laptop. */
export default function Qr({ url }: { url: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(url, { border: 2 });
    return { size, path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("") };
  }, [url]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="The same link as a QR code" shapeRendering="crispEdges">
      <path fill="#fff8e3" d={`M0 0h${size}v${size}H0z`} /><path fill="#17130c" d={path} />
    </svg>
  );
}
