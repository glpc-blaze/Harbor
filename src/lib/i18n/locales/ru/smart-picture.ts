// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Ожидание размера видео",
  "8K video: nothing to add": "Видео 8K: добавлять нечего",
  "Shader files are missing. Open Settings, Shaders.":
    "Файлы шейдеров отсутствуют. Откройте Настройки, Шейдеры.",
  "Film or series": "Фильм или сериал",
  "Full chain": "Полная цепочка",
  "Lighter upscaler": "Облегчённый апскейлер",
  "No upscaler": "Без апскейлера",
  "Sharpen only": "Только резкость",
  "Smart picture": "Умное изображение",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Отключите «Умное изображение» в разделе Настройки, Шейдеры, чтобы выбирать шейдеры самостоятельно.",
  Faithful: "Точный",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Сохраняет рисунок как есть: нейросетевой апскейлер, мягкое восстановление и более тонкие линии.",
  Stylized: "Стилизованный",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Передаёт аниме в Anime4K с предустановкой, выбранной в разделе «Шейдеры для аниме». Резче и с более заметной обработкой.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Без нейросетевого апскейлера. Для ноутбуков и старых видеокарт.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Облегчённый нейросетевой апскейлер. Работает на большинстве видеокарт.",
  "The full chain. Needs a strong graphics card.": "Полная цепочка. Нужна мощная видеокарта.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor сам подбирает шейдеры для каждого видео: один набор для аниме, другой для фильмов и сериалов, с учётом разрешения видео.",
  "Enable Smart picture": "Включить «Умное изображение»",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Один раз скачивает нужные файлы шейдеров. Ваши настройки Anime4K и шейдеров не действуют, пока эта функция включена.",
  "Downloading the shader files...": "Скачивание файлов шейдеров...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Приостановлено: для профиля mpv выбрано «Плавно на слабых ПК».",
  "Resting: videos open in an external player.":
    "Приостановлено: видео открываются во внешнем плеере.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Приостановлено: RTX Video Super Resolution включён и сам масштабирует видео.",
  "Anime4K, fast": "Anime4K, быстрый",
  Upscaler: "Апскейлер",
  "Anime look": "Стиль аниме",
  Strength: "Сила",
  "Automatic step-down": "Автоматическое облегчение",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Раньше воспроизведение шло рывками, поэтому «Умное изображение» теперь работает в облегчённом режиме для такого видео на этом компьютере.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Если видео идёт рывками, «Умное изображение» переходит на облегчённый режим для такого видео и запоминает это.",
  Finishing: "Финальная обработка",
  "Adaptive sharpening, tuned for each resolution.":
    "Адаптивная резкость, настроенная под каждое разрешение.",
  "Thinner anime lines": "Более тонкие линии в аниме",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Делает контуры тоньше после апскейла. Только для аниме, в точном стиле.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Выбор шейдеров следует mpv-anime-build от Chinna95P, используются его настроенные файлы шейдеров.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "«Умное изображение» включено и само выбирает шейдеры. Настройки здесь не действуют, пока вы его не отключите.",
  "Running lighter": "Облегчённый режим",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "При профиле mpv «Максимальное качество» «Умное изображение» во время работы использует собственные фильтры масштабирования и собственный дебандинг.",
};

export default smartPicture;
