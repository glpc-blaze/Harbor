// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Videonun boyutu bekleniyor",
  "8K video: nothing to add": "8K video: eklenecek bir şey yok",
  "Shader files are missing. Open Settings, Shaders.":
    "Gölgelendirici dosyaları eksik. Ayarlar, Gölgelendiriciler bölümünü açın.",
  "Film or series": "Film veya dizi",
  "Full chain": "Tam zincir",
  "Lighter upscaler": "Daha hafif ölçekleyici",
  "No upscaler": "Ölçekleyici yok",
  "Sharpen only": "Yalnızca keskinleştirme",
  "Smart picture": "Akıllı görüntü",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Gölgelendiricileri kendiniz seçmek için Ayarlar, Gölgelendiriciler bölümünden Akıllı görüntüyü kapatın.",
  Faithful: "Aslına sadık",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Çizimi olduğu gibi korur: sinir ağı ölçekleyicisi, hafif bir onarım ve daha ince çizgiler.",
  Stylized: "Stilize",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Animeyi, Anime gölgelendiricileri altında seçilen ön ayarla Anime4K'ya bırakır. Daha keskin ve daha işlenmiş.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Sinir ağı ölçekleyicisi yok. Dizüstü bilgisayarlar ve eski ekran kartları için.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Daha hafif bir sinir ağı ölçekleyicisi. Çoğu ekran kartında çalışır.",
  "The full chain. Needs a strong graphics card.": "Tam zincir. Güçlü bir ekran kartı gerektirir.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor her video için gölgelendiricileri kendisi seçer: biri anime, biri film ve diziler için olmak üzere, videonun çözünürlüğüne göre.",
  "Enable Smart picture": "Akıllı görüntüyü etkinleştir",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Gereken gölgelendirici dosyalarını bir kez indirir. Bu açıkken kendi Anime4K ve gölgelendirici seçimleriniz beklemede kalır.",
  "Downloading the shader files...": "Gölgelendirici dosyaları indiriliyor...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Beklemede: mpv profili Düşük donanımlı bilgisayarlarda akıcı olarak ayarlı.",
  "Resting: videos open in an external player.":
    "Beklemede: videolar harici bir oynatıcıda açılıyor.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Beklemede: RTX Video Super Resolution açık ve videoyu kendisi yükseltiyor.",
  "Anime4K, fast": "Anime4K, hızlı",
  Upscaler: "Ölçekleyici",
  "Anime look": "Anime görünümü",
  Strength: "Güç",
  "Automatic step-down": "Otomatik hafifletme",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Oynatma daha önce takıldığı için Akıllı görüntü artık bu bilgisayarda bu tür videolarda daha hafif çalışıyor.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Bir video takılırsa Akıllı görüntü o tür videolarda daha hafif çalışır ve bunu hatırlar.",
  Finishing: "Son işlemler",
  "Adaptive sharpening, tuned for each resolution.":
    "Her çözünürlük için ayarlanmış uyarlanabilir keskinleştirme.",
  "Thinner anime lines": "Daha ince anime çizgileri",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Yükseltmeden sonra çizgileri inceltir. Yalnızca anime, aslına sadık görünümle.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Seçimler Chinna95P'nin mpv-anime-build yapısını izler ve onun ayarlanmış gölgelendirici dosyaları kullanılır.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Akıllı görüntü açık ve gölgelendiricileri o seçiyor. Buradaki seçimler siz onu kapatana kadar beklemede kalır.",
  "Running lighter": "Daha hafif çalışıyor",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "mpv profili En yüksek kalite iken Akıllı görüntü, çalıştığı sürece kendi ölçekleyicilerini ve kendi bant giderme ayarını kullanır.",
};

export default smartPicture;
