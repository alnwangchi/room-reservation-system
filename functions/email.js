function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

// 僅在預約交易成立時建立通知，收件人與內容不接受用戶端指定。
export function bookingEmail(
  { booker, roomName, date, slots, total, description },
  now
) {
  const name = booker.replace(/[\r\n]/g, ' ');
  return {
    to: 'icecream0933@gmail.com',
    createdAt: now,
    updatedAt: now,
    message: {
      subject: `預約通知 - ${name} 預訂了 ${date} 的 ${roomName}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2 style="color:#2563eb">預約確認</h2>
        <p>預約者：${escapeHtml(name)}</p><p>房間：${roomName}</p>
        <p>日期：${date}</p><p>時段：${slots.join(', ')}</p><p>費用：${total} 點</p>
        ${description ? '<p>備註：' + escapeHtml(description) + '</p>' : ''}
        <p>此為系統自動發送的郵件，請勿直接回覆。</p></div>`,
    },
  };
}
