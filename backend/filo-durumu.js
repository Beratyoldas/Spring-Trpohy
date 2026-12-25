// Filo durumu: her teknenin SON bilinen konumunu bellekte tutar; yeni bağlanan
// izleyiciye tek "pozisyonlar" mesajı olarak verilir.
//
// Neden son mesajı saklamak yetmiyor: simülatör 40 tekneyi tek mesajda yollar
// ama her telefon yalnız kendi teknesini yollar. Son mesaj saklansaydı yeni
// izleyici tek tekne görürdü.

export const AYARLAR = {
  SESSIZ_TEKNE_MS: 30_000, // web/app.js → AYARLAR.SESSIZ_TEKNE_MS ile aynı olmalı
};

export function filoDurumuOlustur(sessizTekneMs = AYARLAR.SESSIZ_TEKNE_MS) {
  const tekneler = new Map(); // tekneId → { tekne, gelisMs }

  return {
    /** Mesajdaki teknelerin son konumunu günceller; mesajda olmayana dokunmaz. */
    guncelle(mesaj, simdiMs = Date.now()) {
      if (!Array.isArray(mesaj?.tekneler)) return;
      for (const tekne of mesaj.tekneler) {
        if (tekne?.tekneId) tekneler.set(tekne.tekneId, { tekne, gelisMs: simdiMs });
      }
    },

    /** Susmuş tekneleri atar, kalanları tek mesajda döner; tekne yoksa null. */
    anlikMesaj(simdiMs = Date.now()) {
      for (const [id, kayit] of tekneler) {
        if (simdiMs - kayit.gelisMs > sessizTekneMs) tekneler.delete(id);
      }
      if (tekneler.size === 0) return null;
      return {
        type: 'pozisyonlar',
        ts: Math.floor(simdiMs / 1000),
        tekneler: [...tekneler.values()].map((k) => k.tekne),
      };
    },
  };
}
