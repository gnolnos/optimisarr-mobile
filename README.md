# Optimisarr Mobile (MVP)

Ứng dụng **React Native / Expo** để điều khiển và theo dõi server [Optimisarr](https://github.com/Jellman86/optimisarr) từ iPhone / Android — không cần mở web browser.

Bao quanh đúng API REST + SignalR mà web UI vốn dùng; không cần tác giả "mở" gì thêm.

## Tính năng (MVP)

- **Status** — số job đang xử lý / chờ / sẵn sàng thay, file đã tối ưu, dung lượng & % tiết kiệm, biểu đồ tiết kiệm theo ngày (7/30 ngày), tạm dừng/tiếp tục queue.
- **Jobs** — danh sách job **realtime** (qua SignalR `/hubs/jobs`; tự fallback về polling nếu mất kết nối), tap vào một job để:
  - `Replace` nguyên bản, `Retry`, `Cancel` (chỉ hiện nút hợp lệ với trạng thái của job),
  - `Approve size preflight`, `Accept below target`,
  - xem log FFmpeg.
- **Thư viện** (mở từ tab Status) — số file và số file nên tối ưu của từng thư viện; **quét file mới**, xếp hàng cả thư viện, hoặc tìm/lọc và xếp hàng từng file.
- **Approve** — hai nhóm chờ bạn quyết:
  - *Sẵn sàng thay*: so sánh A/B rồi **thay** (bản gốc vào khu cách ly, vẫn khôi phục được).
  - *Đã thay*: **khôi phục bản gốc**, hoặc **xoá bản gốc** để lấy lại dung lượng. Trên server đây là lệnh `approve`: xoá vĩnh viễn, không khôi phục được.
- **Workers** — danh sách worker (online/offline/draining, encoder, job đang chạy), `Tạm ngừng / nhận việc lại / Khóa`, và mục **Ghép worker mới** (tạo mã ghép để sidecar nhập/quét).
- **Lịch chạy** (mở từ tab Status) — trả lời câu "sao bây giờ chưa chạy gì?": trạng thái điều phối kèm lý do (có người đang xem trên Jellyfin/Plex, đĩa làm việc thấp, khung giờ của thư viện đang đóng), số job đang chạy trên hạn mức, chu kỳ quét thư viện, dung lượng trống, và khung giờ tự xếp hàng của từng thư viện (đang trong/ngoài khung, có qua đêm không, có tự thay sau khi kiểm không).
- **Cài đặt** — chọn **2 chế độ mạng**:
  - **Nội bộ (LAN)**: cho phép `http://` trần (vd `http://192.168.100.199:8787`).
  - **Bên ngoài**: **bắt buộc HTTPS**; nhập `http://` ở chế độ này bị chặn.
  - Ô nhập **Admin token** (Bearer); hiện cảnh báo nếu để trống.

## Cài app (không cần Expo Go)

Mỗi lần nhánh `main` thay đổi, GitHub Actions tự đóng gói và đăng lên trang [Releases](https://github.com/gnolnos/optimisarr-mobile/releases/latest):

- **Android** — tải `optimisarr.apk`, mở file và cho phép cài từ nguồn này. Bản mới cài đè lên bản cũ.
- **iPhone** — `optimisarr-unsigned.ipa` chưa ký; cài qua Sideloadly hoặc AltStore bằng Apple ID của bạn (Apple ID miễn phí phải cài lại sau mỗi 7 ngày).

## Chạy thử (cùng mạng LAN với server)

```bash
cd optimisarr-mobile
npm install
npx expo start
```

Mở **Expo Go** trên iPhone/Android (cùng wifi), quét QR. Vào tab **Cài đặt**, chọn **Nội bộ (LAN)**, nhập `http://192.168.100.199:8787`, bấm **Lưu & kiểm tra**.

> Bản chạy thử qua Expo Go không cần cấu hình thêm (Expo Go cho phép HTTP trần). Bản **standalone build** (iphone APK/TestFlight) đã bật `NSAllowsArbitraryLoads` (iOS) và `usesCleartextTraffic` (Android, qua `expo-build-properties`) trong `app.json` để HTTP trần hoạt động.

## So sánh A/B và file MKV (iPhone)

iPhone chỉ đọc được MP4/HLS — không đọc được MKV. Server có **stream-remux** sẽ tự chuyển `.mkv`
sang MP4 ngay lúc phát (copy codec, không mã hoá lại, gần như tức thì). Nếu server trả về file MKV
thô, app báo rõ *"iPhone không đọc được MKV"* kèm nút thử phát, thay vì để một khung đen. Android
phát MKV trực tiếp nên không bị chặn.

App cũng không phụ thuộc `/api/stream/sign`: server nào chưa có route ký URL thì app gọi thẳng
`/api/…/content` kèm header Bearer, nên A/B vẫn mở được với các bản server cũ.

## Bảo mật (nên làm trước khi dùng thật)

- Đặt **`OPTIMISARR_ADMIN_TOKEN`** trên container Unraid (Settings → Docker → Edit → thêm biến). Sau đó ai cũng phải nhập Bearer token. Token không được lưu ra ngoài — app giữ trong AsyncStorage.
- `http://` chỉ nên dùng **chế độ Nội bộ**. Ra mạng ngoài: dùng reverse proxy + HTTPS và chọn chế độ **Bên ngoài**.

## Cấu trúc

```
App.tsx                      # điều hướng (stack + bottom tabs, theme tối)
app.json                     # cấu hình Expo; ATS/cleartext cho standalone build
src/config.ts                # baseUrl + token + chế độ mạng (AsyncStorage)
src/api/client.ts            # fetch wrapper (Bearer, JSON, lỗi chuẩn hoá)
src/api/types.ts             # kiểu dữ liệu (khớp JSON server)
src/api/endpoints.ts         # hàm gọi các endpoint cần thiết
src/state/JobsContext.tsx    # SignalR + fallback poll, thông báo, cache offline
src/schedule.ts              # khung giờ (qua đêm), hạn mức job, chuỗi mô tả "ai đang xem"
src/screens/                 # Status, Jobs, JobDetail, Approve, Workers, Settings, Libraries, Library, Schedule
```

## Ghi chú

- Endpoint khớp source `web/src/lib/api.ts` của Optimisarr.
- SignalR dùng `@microsoft/signalr`; nếu connect thất bại app tự chuyển sang poll mỗi 5s.
- Chỉ là MVP — nhiều endpoint (setup, media plan/preview, settings của server …) chưa đưa vào UI.
