export default function BrowserConsole({
  url,
  title = "원격 브라우저 세션 화면",
  sandboxed = false,
  aspectRatio,
}: {
  url: string;
  title?: string;
  sandboxed?: boolean;
  aspectRatio?: number;
}) {
  return (
    <iframe
      title={title}
      src={url}
      sandbox={sandboxed ? "allow-scripts allow-same-origin allow-pointer-lock" : undefined}
      referrerPolicy={sandboxed ? "no-referrer" : undefined}
      style={{
        ...(aspectRatio ? { aspectRatio, maxHeight: 720 } : { height: 540 }),
        width: "100%",
        border: 0,
        borderRadius: 12,
        background: "#FFF",
      }}
    />
  );
}
