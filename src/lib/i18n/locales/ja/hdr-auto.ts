// The HDR choice "Automatic, match the display" (Windows).
const hdrAuto: Record<string, string> = {
  "Automatic, match the display": "自動（ディスプレイに合わせる）",
  'Plays like "True HDR, embedded" while HDR is turned on in Windows for the display, and like "Tonemap to SDR" while it is off. Follows the display during playback too. With Line-free video mode on, HDR that is turned on in the middle of a video takes effect the next time the player opens.':
    "WindowsでディスプレイのHDRがオンの間は「True HDR（埋め込み）」と同じように、オフの間は「SDRにトーンマッピング」と同じように再生します。再生中でも自動で切り替わります。「輝線除去モード」がオンの場合、動画の途中でオンにしたHDRは、次にプレーヤーを開いたときから反映されます。",
};

export default hdrAuto;
