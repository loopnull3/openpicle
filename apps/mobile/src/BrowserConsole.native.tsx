import { useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { ErrorNotice } from "./ui";
// `title` labels the web iframe; the native WebView has no equivalent.
export default function BrowserConsole({
  url,
  aspectRatio,
}: {
  url: string;
  title?: string;
  sandboxed?: boolean;
  /** Size the view to the remote screen (e.g. 1.6 for the 1280×800 desktop). */
  aspectRatio?: number;
}) {
  const [error, setError] = useState("");
  return (
    <View>
      <ErrorNotice error={error} />
      <WebView
        source={{ uri: url }}
        onError={(event) => setError(event.nativeEvent.description)}
        // noVNC needs no zoom of its own: it scales the remote screen to the view.
        scalesPageToFit={false}
        setBuiltInZoomControls={false}
        allowsInlineMediaPlayback
        style={
          aspectRatio
            ? { width: "100%", aspectRatio, borderRadius: 12, backgroundColor: "#000" }
            : { height: 520, borderRadius: 12 }
        }
      />
    </View>
  );
}
