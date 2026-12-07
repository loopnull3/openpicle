// 자체 호스팅 오이 서버는 집 와이파이에서 http://192.168.0.10:8080 처럼 HTTPS 없이 열리는 경우가 많아요.
// 안드로이드 9부터 릴리스 앱은 평문 HTTP를 막으므로, 앱 매니페스트에서 허용합니다.
// (인터넷에 공개하는 서버는 HTTPS 도메인이나 VPN 주소를 쓰세요.)
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (next) => {
    for (const application of next.modResults.manifest.application ?? []) {
      application.$["android:usesCleartextTraffic"] = "true";
    }
    return next;
  });
};
