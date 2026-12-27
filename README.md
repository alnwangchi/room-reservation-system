# 房間預訂系統

一個基於React的琴房管理系統，提供直觀的用戶界面來查看琴房信息。

## 功能特色

### 首頁 (/)

- 顯示所有可用房間的列表
- 每個房間卡片包含名稱、容量、價格、描述等信息
- 直接從首頁進行房間預訂

### 預訂頁面 (/booking/:roomId)

- 互動式日曆選擇預訂日期
- 時段選擇（上午、下午、晚上）
- 多時段選擇和預訂表單
- 費用計算和清潔費顯示

### 我的預訂 (/my-bookings)

- 左右分欄設計：左側用戶信息，右側預訂記錄
- 顯示用戶儲值餘額和統計信息
- 預訂卡片包含時段詳情和操作按鈕

### 收益分析 (/revenue-analysis)

- 基於房間配置的收益預估計算
- 考慮租用率和清潔費的詳細分析
- 提供收益優化建議

### 登入頁面 (/login)

- Google 登入
- 響應式設計，支援手機和桌面

## 技術棧

- **前端框架**: React 18
- **路由管理**: React Router v6
- **構建工具**: Vite
- **樣式框架**: Tailwind CSS
- **圖標**: Heroicons (SVG)

## 快速開始

### 安裝依賴

```bash
npm ci
npm --prefix functions install
```

### 啟動開發服務器

使用 Node.js 22、Java 21 和 Firebase CLI。開發模式只使用本機模擬器，不再模擬已登入的管理員，也不會寄出通知信。在兩個終端機依序啟動模擬器和 Vite。

```bash
firebase emulators:start --only auth,firestore,functions --project demo-room-system
```

```bash
npm run dev
```

開啟 `http://localhost:5678`，透過 Auth Emulator 建立測試 Google 帳號。正式建置和 preview 使用環境變數指定的專案，請勿用正式帳號試扣點數。

### Firestore 驗收

```bash
npm test
npm run test:firestore
npm run lint
npm run build
```

第一項用記憶體資料測試交易邏輯。第二項只連本機 8080 的 Firestore Emulator，執行實際規則與 Admin SDK 交易，必須看到測試通過的 TAP 摘要。另用本機 Auth、Functions、Firestore 三個模擬器走一次 UI 流程，驗證登入、管理員調點、開關時段、多時段下單、取消、退款、收益和取消紀錄。

### 正式切換

不要單獨發布 `firestore.rules`。舊站直接寫入預約與點數，新規則只讓 Cloud Functions 處理這些寫入。

1. 匯出備份資料，保留當前規則、前端及函式版本。清查所有管理員與其 Auth UID、完整信箱和啟用狀態。舊站曾公開讀寫，須核對餘額、舊預約費用及房間時段和會員月紀錄是否相符。信箱前綴衝突須人工核對，不能直接覆蓋帳戶。
2. 在隔離專案驗收後，安排切換時間，暫停舊站寫入，清查期間新增的變更。限定部署本專案四支函式，保留原本的寄信擴充功能。
3. 切換 Vercel 前端和正式規則，請使用者重新載入舊頁籤。確認登入、歷史預約讀取及後台查詢正常。舊月紀錄缺少 bookingTime、擁有者或價格不一致時，會拒絕自動退款，需核對原始紀錄。
4. 若有異常，暫停交易，保留限制寫入的規則，回復相容版本。不要回復允許公開讀寫的測試規則。

```bash
firebase deploy --project room-reservation-fc535 --only functions:bookRoom,functions:cancelReservation,functions:adjustBalance,functions:roomAvailability
# 在切換時段與新版前端一起啟用
firebase deploy --project room-reservation-fc535 --only firestore:rules
```

### 構建生產版本

```bash
npm run build
```

### 預覽生產版本

```bash
npm run preview
```

## 項目結構

```
src/
├── components/          # 可重用組件
│   ├── Navigation.jsx  # 導航組件
│   ├── RoomCard.jsx    # 房間卡片組件
│   ├── BookingModal.jsx # 預訂彈窗組件
│   ├── TimeSlotButton.jsx # 時段按鈕組件
│   └── RevenueCalculator.jsx # 收益計算器組件
├── pages/              # 頁面組件
│   ├── Home.jsx        # 首頁（房間列表）
│   ├── Booking.jsx     # 預訂頁面
│   ├── MyBookings.jsx  # 我的預訂頁面
│   ├── Login.jsx       # 登入頁面
│   └── RevenueAnalysis.jsx # 收益分析頁面
├── constants/           # 常數定義
│   └── index.js        # 所有常數
├── App.jsx             # 主應用組件
├── main.jsx            # 應用入口
└── index.css           # 全局樣式
```

## 頁面說明

### 首頁 (/)

- 系統歡迎信息
- 主要功能特性展示
- 漸變背景和卡片式佈局

### 房間列表 (/rooms)

- 顯示琴房信息
- 琴房狀態（可預約/已預訂）
- 費用和設備信息
- 響應式單列佈局

### 我的預訂 (/my-bookings)

- 個人預訂記錄
- 預訂狀態管理
- 取消和確認操作
- 卡片式佈局設計

## 設計特色

- **Tailwind CSS**: 使用實用優先的CSS框架
- **響應式設計**: 支持移動端、平板和桌面端
- **現代化UI**: 圓角、陰影、漸變等現代設計元素
- **圖標系統**: 使用Heroicons SVG圖標
- **色彩系統**: 一致的主題色彩和狀態色彩

## 開發說明

- 使用React Hooks管理狀態
- 完全基於Tailwind CSS的樣式系統
- 組件化架構
- 路由保護（可擴展）
- 熱重載開發體驗

## 瀏覽器支持

- Chrome (推薦)
- Firefox
- Safari
- Edge

## 許可證

MIT License
