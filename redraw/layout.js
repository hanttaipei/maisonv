const icon=path=>`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const range=(id,title,value)=>`<label class="rd-range"><span>${title}</span><output for="${id}">${value}%</output><input type="range" min="0" max="100" value="${value}" id="${id}"></label>`;
const check=(id,title,on=false)=>`<label class="rd-check"><input id="${id}" type="checkbox" ${on?'checked':''}>${title}</label>`;
const upload=icon('M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4');
const star=icon('M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8ZM19 2v5m-2.5-2.5h5M19 17v4m-2-2h4');
export const markup=`
<div class="rd-panel">
 <div class="rd-in">
  <div class="rd-row"><h1>AI Redraw</h1><span class="rd-local">${icon('M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2')}Trên máy bạn</span></div>
  <fieldset id="rdOptions">
   <div id="rdModes" role="group" aria-label="Cách vẽ lại">
    <button data-kind="restore">${icon('M4 10a8 8 0 1 1 2 8M4 4v6h6M12 8v5l3 2')}Phục hồi</button>
    <button data-kind="shirt">${icon('m8 3-6 3 2 5 2-1v11h12V10l2 1 2-5-6-3a4 4 0 0 1-8 0Z')}Ảnh áo</button>
    <button data-kind="art">${star}Sáng tạo</button>
   </div>
   <p id="rdExplain"></p>
   <div id="rdSource" hidden>
    <div class="rd-row"><div><strong id="rdName"></strong><small id="rdOriginal"></small></div><button id="rdChange">Đổi ảnh</button></div>
    <button id="rdGrab" class="rd-link" hidden>Lấy ảnh đang mở ở Tách màu</button>
   </div>
   <div data-for="restore">
    ${range('rdSmooth','Giảm nhiễu',40)}
    ${range('rdRepair','Vá nét bị tróc',0)}
    <small id="rdRepairHelp">Vá lỗ nhỏ trên nền trong. Để 0% nếu muốn giữ nét cũ.</small>
    ${check('rdProtect','Giữ màu các mảng in',true)}
    ${check('rdRemove','Tách nền đơn sắc')}
   </div>
   <div data-for="shirt" hidden>
    <div class="rd-row"><b>Vùng hình in</b><button id="rdReset" class="rd-link">Đặt lại khung</button></div>
    ${check('rdMesh','Nắn nếp áo bằng lưới 9 điểm')}
    <small id="rdMeshTip" hidden>Kéo các chấm nhỏ theo đường cong trên vải. Dùng phím mũi tên để chỉnh từng điểm.</small>
    ${range('rdClean','Giảm vân vải',65)}
    ${range('rdLight','Cân bằng ánh sáng',60)}
   </div>
   <div id="rdMatte" hidden>
    <div class="rd-row">
      <button id="rdPick" aria-pressed="false"><i id="rdSwatch"></i><span id="rdPickText">Chọn màu áo</span></button>
      <button id="rdAuto" class="rd-link">Tự nhận màu</button>
    </div>
    ${range('rdTol','Ngưỡng tách',42)}
    ${check('rdInside','Giữ màu nền trong nét khép kín')}
   </div>
   <div data-for="art" hidden>
     <label class="rd-row">Phong cách<select id="rdStyle"><option value="0">Truyện tranh</option><option value="1">Khắc gỗ</option><option value="2">Neon</option></select></label>
     ${range('rdStrength','Mức sáng tạo',72)}
     <div class="rd-row"><span id="rdSeed"></span><button id="rdShuffle">${icon('M3 5h2c6 0 7 14 13 14h3m-3-3 3 3-3 3M3 19h2c2 0 3-2 4-4m5-7c1-2 2-3 4-3h3m-3-3 3 3-3 3')}Đổi biến thể</button></div>
   </div>
   <div class="rd-line"></div>
   <div class="rd-row"><b>Kích thước xuất</b><span class="rd-muted">PNG · 300 DPI</span></div>
   <div id="rdSizes" role="group" aria-label="Tỷ lệ xuất"><button data-scale="1">1×</button><button data-scale="2">2×</button><button data-scale="4">4×</button></div>
   <small id="rdSize"></small>
   <small id="rdSmall" hidden></small>
   <small id="rdModel"></small>
  </fieldset>
 </div>
 <div class="rd-actions">
  <div role="status" id="rdMsg" aria-live="polite"></div>
  <progress id="rdProgress" max="1" value="0" hidden></progress>
  <div class="rd-row"><button id="rdGo" class="pri">${star}<span id="rdGoLabel">Phục hồi ảnh</span></button><button id="rdStop" hidden>Hủy</button><button id="rdSave" class="pri" hidden>${icon('M12 3v13m-5-5 5 5 5-5M4 15v6h16v-6')}Tải PNG</button></div>
  <div class="rd-links"><button id="rdBack" class="rd-link" hidden></button><button id="rdTransfer" class="rd-link" hidden>Chuyển sang Tách màu →</button></div>
 </div>
</div>
<div class="rd-work">
 <div id="rdBar" hidden>
  <div class="rd-row" role="group" aria-label="Xem ảnh"><button data-view="source">Ảnh gốc</button><button data-view="split">So sánh</button><button data-view="result">Kết quả</button></div>
  <div class="rd-row"><button id="rdMinus" aria-label="Thu nhỏ">−</button><button id="rdZoom" title="Vừa khung">Vừa khung</button><button id="rdPlus" aria-label="Phóng to">+</button>
  <select id="rdBg" aria-label="Nền để xem thử"><option value="grid">Ô caro</option><option value="dark">Đen</option><option value="light">Trắng</option><option value="gray">Xám</option></select></div>
 </div>
 <div id="rdViewport">
  <div id="rdEmpty">
    <div class="rd-art"><img alt="" id="rdHero"><span>${star}</span></div>
    <h2>Đưa thiết kế vào đây</h2>
    <p id="rdDrop">Kéo thả ảnh hoặc dán từ bộ nhớ tạm</p>
    <div class="rd-load"><button id="rdBrowse" class="pri">${upload}Mở ảnh</button><button id="rdDemo">Thử ảnh mẫu</button></div>
    <button id="rdImport" class="rd-link" hidden>Dùng ảnh đang mở ở Tách màu</button>
    <small>PNG, JPG, WebP · Ảnh được xử lý trong trình duyệt</small>
  </div>
  <div id="rdFrame" hidden data-bg="grid">
    <div id="rdPixels"></div>
    <div id="rdGuide" hidden>
     <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><path id="rdOutside" fill-rule="evenodd" fill="#08080694"/><path id="rdLines" fill="none" stroke="#ffedbf" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
    </div>
    <div id="rdSplit" hidden role="slider" tabindex="0" aria-label="Phần ảnh gốc" aria-valuemin="0" aria-valuemax="100"><span>‹ ›</span></div>
  </div>
 </div>
 <div id="rdRetouch" hidden role="group" aria-label="Chỉnh tay kết quả">
   <button id="rdErase">Tẩy</button><button id="rdBring" title="Tô để lấy lại phần ảnh gốc vừa bị tách mất">Lấy lại nét gốc</button>
   <select id="rdRadius" aria-label="Đường kính cọ"><option value="6">6 px</option><option value="14" selected>14 px</option><option value="30">30 px</option><option value="52">52 px</option></select>
   <button id="rdUndo" title="Hoàn tác nét cọ vừa vẽ">Hoàn tác</button>
 </div>
 <div id="rdStatus" hidden><span id="rdHint"></span></div>
</div>
<input type="file" hidden id="rdFile" accept="image/png,image/jpeg,image/webp">
`;
