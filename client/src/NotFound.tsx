// Any address that is not one of the game's pages: a real «not found» page (served with status 404,
// so search engines do not index made-up addresses as copies of the game).
import { useEffect } from 'react';

export function NotFoundPage() {
  useEffect(() => {
    document.title = 'الصفحة غير موجودة · الصندوق';
  }, []);
  return (
    <main className="privacy-page center" dir="rtl">
      <h1>الصفحة غير موجودة</h1>
      <p>الرابط الذي فتحته غير صحيح أو لم يعد موجوداً.</p>
      <p>
        <a className="btn primary" href="/">اذهب إلى اللعبة</a>
      </p>
    </main>
  );
}
