# Máy chủ trung gian cho “AI vẽ lại” (Cloudflare Worker)

OpenAI không nhận lệnh vẽ ảnh gửi thẳng từ một trang web. Vì vậy nút **“Vẽ lại qua API”** trong tab **Từ mockup** của maisonv.xyz gửi ảnh qua một máy chủ trung gian nhỏ. Máy chủ này chạy miễn phí trên Cloudflare và chỉ làm một việc: chuyển ảnh tới OpenAI rồi trả kết quả về.

- **Key OpenAI nằm trên Cloudflare**, không bao giờ gửi về trình duyệt.
- Trang web chỉ giữ một **mã truy cập**. Ai không có mã thì không dùng được tiền OpenAI của bạn.
- Máy chủ chỉ chuyển 2 loại lệnh vẽ ảnh, không lưu và không ghi lại gì.
- Code: [`worker.js`](worker.js).

Cài một lần, mất khoảng 10 phút.

## 1. Lấy API key OpenAI

1. Vào <https://platform.openai.com>, đăng nhập.
2. Vào **Billing** và nạp tiền. Mỗi lần vẽ ảnh bị trừ tiền.
3. Nên đặt **giới hạn chi tiêu hằng tháng** (Limits) để không bị trừ quá tay.
4. Vào **API keys**, bấm **Create new secret key**, chép key (bắt đầu bằng `sk-`). Giữ kín key này.
5. Mô hình vẽ ảnh GPT Image có thể yêu cầu **xác minh tổ chức** (Organization Verification). Nếu trang báo cần xác minh, làm trong **Settings → Organization**.

## 2. Tạo Worker trên Cloudflare

Tên nút trên Cloudflare có thể khác đôi chút theo thời điểm.

1. Tạo tài khoản miễn phí tại <https://dash.cloudflare.com/sign-up>.
2. Vào **Workers & Pages** → **Create** → chọn mẫu **Hello World** (Worker).
3. Đặt tên `maisonv-ai` → **Deploy**.
4. Bấm **Edit code**. Xóa hết code mẫu.
5. Dán toàn bộ nội dung file `worker.js`. Bản để chép: <https://raw.githubusercontent.com/hanttaipei/maisonv/main/proxy/worker.js>.
6. Bấm **Deploy**.
7. Chép địa chỉ của Worker. Nó có dạng `https://maisonv-ai.<tên-tài-khoản>.workers.dev`.

## 3. Tạo mã truy cập

1. Mở maisonv.xyz → tab **Từ mockup** → mục **3 · AI vẽ lại cho nét** → **Hoặc vẽ tự động qua API OpenAI**.
2. Bấm **Tạo mã**. Trang tạo một mã ngẫu nhiên 32 ký tự và chép sẵn vào bộ nhớ tạm.

## 4. Thêm 2 secret cho Worker

Trên Cloudflare: Worker `maisonv-ai` → **Settings** → **Variables and Secrets** → **Add**. Chọn loại **Secret** cho cả hai:

| Tên | Giá trị |
| --- | --- |
| `OPENAI_API_KEY` | API key OpenAI ở bước 1 |
| `ACCESS_CODE` | Mã truy cập ở bước 3 |

Bấm **Deploy** để lưu.

Không bắt buộc: thêm biến thường `ALLOWED_ORIGINS` nếu trang chạy ở địa chỉ khác `https://maisonv.xyz`. Ghi các địa chỉ cách nhau bằng dấu phẩy.

## 5. Nối trang với Worker

Trong mục **Hoặc vẽ tự động qua API OpenAI** trên maisonv.xyz:

1. Dán địa chỉ Worker vào ô đầu tiên.
2. Ô thứ hai là mã truy cập. Nếu vừa bấm Tạo mã thì mã đã có sẵn.
3. Tích **Nhớ mã trên trình duyệt này** nếu đây là máy của bạn.
4. Bấm **Kiểm tra kết nối**. Lần kiểm tra này không vẽ ảnh nên không tốn tiền.
5. Khi thấy dòng *“Mọi thứ đã sẵn sàng”* là dùng được nút **Vẽ lại qua API**.

## Khi gặp lỗi

| Trang báo | Cách sửa |
| --- | --- |
| Không kết nối được máy chủ trung gian | Kiểm tra địa chỉ Worker và đã bấm Deploy chưa. Nếu trang chạy ở địa chỉ khác maisonv.xyz, thêm địa chỉ đó vào `ALLOWED_ORIGINS`. |
| Mã truy cập không đúng | Mã ở trang phải giống hệt secret `ACCESS_CODE`. |
| Chưa có đủ 2 secret | Thêm `OPENAI_API_KEY` và `ACCESS_CODE`, rồi bấm Deploy. |
| API key OpenAI không đúng | Tạo key mới trên platform.openai.com, rồi sửa secret `OPENAI_API_KEY`. |
| Cần xác minh tổ chức | Làm Organization Verification trên platform.openai.com. |
| Hết hạn mức hoặc hết tiền | Nạp thêm tiền trong Billing của OpenAI. |

Nếu lộ mã truy cập, đổi secret `ACCESS_CODE` trên Cloudflare. Mã cũ hết tác dụng ngay.

## Chi phí

- Cloudflare Workers gói miễn phí cho 100.000 lượt gọi mỗi ngày, quá đủ cho việc này.
- Tiền vẽ ảnh tính theo bảng giá của OpenAI, vào tài khoản có key ở bước 1.

## Cài bằng dòng lệnh (không bắt buộc)

Nếu máy có Node.js, chạy trong thư mục `proxy`:

```
npx wrangler deploy
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put ACCESS_CODE
```

Muốn cho khách tự dùng key OpenAI của họ qua Worker này thì thêm biến `ALLOW_OWN_KEY` = `1`. Mặc định tắt, để Worker không thành cửa chuyển tiếp cho người lạ.
