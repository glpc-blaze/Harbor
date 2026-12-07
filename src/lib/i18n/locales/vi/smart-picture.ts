// Smart picture: Settings, Shaders, the player's shader menu and the stats overlay.
const smartPicture: Record<string, string> = {
  "Waiting for the video's size": "Đang chờ kích thước video",
  "8K video: nothing to add": "Video 8K: không cần thêm gì",
  "Shader files are missing. Open Settings, Shaders.":
    "Thiếu tệp bộ đổ bóng. Hãy mở Cài đặt, Bộ đổ bóng.",
  "Film or series": "Phim điện ảnh hoặc phim bộ",
  "Full chain": "Chuỗi đầy đủ",
  "Lighter upscaler": "Bộ nâng cấp hình ảnh nhẹ hơn",
  "No upscaler": "Không dùng bộ nâng cấp hình ảnh",
  "Sharpen only": "Chỉ làm sắc nét",
  "Smart picture": "Hình ảnh thông minh",
  "Switch Smart picture off in Settings, Shaders to choose shaders yourself.":
    "Tắt Hình ảnh thông minh trong Cài đặt, Bộ đổ bóng để tự chọn bộ đổ bóng.",
  Faithful: "Trung thực",
  "Keeps the drawing as it is: a neural upscaler, a gentle restore and thinner lines.":
    "Giữ nguyên nét vẽ: bộ nâng cấp hình ảnh bằng mạng nơ-ron, khôi phục nhẹ nhàng và đường nét mảnh hơn.",
  Stylized: "Cách điệu",
  "Hands anime to Anime4K, with the preset chosen under Anime Shaders. Sharper and more processed.":
    "Giao anime cho Anime4K, với mẫu đặt sẵn đã chọn trong Bộ đổ bóng anime. Sắc nét hơn và được xử lý nhiều hơn.",
  "No neural upscaler. For laptops and older graphics cards.":
    "Không dùng bộ nâng cấp bằng mạng nơ-ron. Dành cho laptop và card đồ họa đời cũ.",
  "A lighter neural upscaler. Runs on most graphics cards.":
    "Bộ nâng cấp bằng mạng nơ-ron nhẹ hơn. Chạy được trên hầu hết card đồ họa.",
  "The full chain. Needs a strong graphics card.": "Chuỗi đầy đủ. Cần card đồ họa mạnh.",
  "Harbor picks the shaders for each video by itself: one set for anime, one for films and series, matched to the video's resolution.":
    "Harbor tự chọn bộ đổ bóng cho từng video: một bộ cho anime, một bộ cho phim điện ảnh và phim bộ, phù hợp với độ phân giải của video.",
  "Enable Smart picture": "Bật Hình ảnh thông minh",
  "Downloads the shader files it needs once. Your own Anime4K and shader choices rest while this is on.":
    "Tải các tệp bộ đổ bóng cần thiết một lần. Các lựa chọn Anime4K và bộ đổ bóng của riêng bạn sẽ tạm nghỉ khi tính năng này đang bật.",
  "Downloading the shader files...": "Đang tải các tệp bộ đổ bóng...",
  "Resting: the mpv profile is set to Smooth on weak PCs.":
    "Tạm nghỉ: cấu hình mpv đang đặt là Mượt trên PC yếu.",
  "Resting: videos open in an external player.":
    "Tạm nghỉ: video được mở bằng trình phát bên ngoài.",
  "Resting: RTX Video Super Resolution is on and upscales the video itself.":
    "Tạm nghỉ: RTX Video Super Resolution đang bật và tự nâng cấp hình ảnh video.",
  "Anime4K, fast": "Anime4K, nhanh",
  Upscaler: "Bộ nâng cấp hình ảnh",
  "Anime look": "Phong cách anime",
  Strength: "Cường độ",
  "Automatic step-down": "Tự động giảm mức",
  "Playback stuttered before, so Smart picture now runs lighter for that kind of video on this computer.":
    "Trước đây video phát bị giật, nên Hình ảnh thông minh hiện chạy nhẹ hơn cho loại video đó trên máy tính này.",
  "If a video stutters, Smart picture runs lighter for that kind of video and remembers it.":
    "Nếu video bị giật, Hình ảnh thông minh sẽ chạy nhẹ hơn cho loại video đó và ghi nhớ điều này.",
  Finishing: "Hoàn thiện",
  "Adaptive sharpening, tuned for each resolution.":
    "Làm sắc nét thích ứng, tinh chỉnh cho từng độ phân giải.",
  "Thinner anime lines": "Đường nét anime mảnh hơn",
  "Makes line art finer after upscaling. Anime only, with the faithful look.":
    "Làm nét vẽ mảnh hơn sau khi nâng cấp hình ảnh. Chỉ dành cho anime, với phong cách trung thực.",
  "The choices follow mpv-anime-build by Chinna95P, and its tuned shader files are used.":
    "Các lựa chọn dựa theo mpv-anime-build của Chinna95P và dùng các tệp bộ đổ bóng đã được tinh chỉnh của bản dựng này.",
  "Smart picture is on and picks the shaders. The choices here rest until you switch it off.":
    "Hình ảnh thông minh đang bật và tự chọn bộ đổ bóng. Các lựa chọn ở đây tạm nghỉ cho đến khi bạn tắt tính năng này.",
  "Running lighter": "Đang chạy nhẹ hơn",
  "With the mpv profile Maximum quality, Smart picture uses its own scalers and deband while it runs.":
    "Với cấu hình mpv Chất lượng tối đa, Hình ảnh thông minh dùng bộ co giãn và tính năng khử dải màu của riêng mình trong khi chạy.",
};

export default smartPicture;
