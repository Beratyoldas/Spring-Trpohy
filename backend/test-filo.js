// Duman testi: filo durumu — birden çok yayıncı (telefon) birbirinin teknesini
// silmemeli, susan tekne süresi dolunca düşmeli.
// 1) saf mantık (her zaman)  2) gerçek sunucu + iki ingest bağlantısı (DB varsa)
// Çalıştır: cd backend && npm run test-filo
//
// DB kapalıysa 2. bölüm BAŞARISIZ SAYILMAZ, ATLANIR (ingest token'ı DB'de).
import { existsSync } from 'node:fs';
import { WebSocket } from 'ws';
import { kapat as dbKapat, saglikKontrol, sorgu } from './db.js';
import { filoDurumuOlustur } from './filo-durumu.js';
import { baslat } from './sunucu.js';
import { tokenHashle, tokenUret } from './token.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const PORT = 3098;
const SESSIZ_MS = 1500; // testte kısa sınır; canlıda 30 sn
let basarisiz = 0;

function esit(ad, bulunan, beklenen) {
  const gecti = bulunan === beklenen;
  console.log(`  ${gecti ? 'GECTI' : 'KALDI'}  ${ad}${gecti ? '' : ` (bulunan: ${bulunan}, beklenen: ${beklenen})`}`);
  if (!gecti) basarisiz++;
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const mesaj = (tekneId, lat = 41.05) => ({
  type: 'pozisyonlar',
  ts: Math.floor(Date.now() / 1000),
  tekneler: [{ tekneId, lat, lon: 29.04, cog: 90, sog: 5, ts: Math.floor(Date.now() / 1000) }],
});
const idler = (m) => (m ? m.tekneler.map((t) => t.tekneId).sort().join(',') : 'yok');

function safMantik() {
  console.log('\n--- filo durumu (saf) ---');
  const filo = filoDurumuOlustur(30_000);
  esit('başta mesaj yok', filo.anlikMesaj(0), null);
  filo.guncelle(mesaj('A', 41.01), 0);
  filo.guncelle(mesaj('B'), 1000);
  esit('iki yayıncı birleşir', idler(filo.anlikMesaj(1000)), 'A,B');
  filo.guncelle(mesaj('A', 41.02), 20_000);
  esit('aynı teknenin son konumu geçerli', filo.anlikMesaj(20_000).tekneler.find((t) => t.tekneId === 'A').lat, 41.02);
  esit('30 sn susan B düşer, A kalır', idler(filo.anlikMesaj(31_001)), 'A');
  filo.guncelle({ type: 'pozisyonlar' }, 32_000);
  filo.guncelle({ type: 'pozisyonlar', tekneler: [null, {}] }, 32_000);
  esit('bozuk mesaj durumu bozmaz', idler(filo.anlikMesaj(32_000)), 'A');
}

function ac(yol, basliklar) {
  const ws = new WebSocket(`ws://localhost:${PORT}/canli${yol}`, { headers: basliklar });
  ws.gelen = [];
  ws.on('message', (v) => ws.gelen.push(JSON.parse(v.toString())));
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

async function sunucuylaTest() {
  if (!(await saglikKontrol()).ok) {
    console.log('\n[filo] sunuculu bölüm ATLANDI — veritabanına ulaşılamıyor.');
    return;
  }
  console.log('\n--- iki yayıncı, gerçek sunucu ---');
  const { rows } = await sorgu("insert into kulupler (ad) values ('__filo_testi__') returning id");
  const kulupId = rows[0].id;
  const sunucu = baslat(PORT, { sessizTekneMs: SESSIZ_MS });
  try {
    const token = tokenUret();
    await sorgu('insert into tokenlar (kulup_id, rol, hash, ad) values ($1, $2, $3, $4)', [
      kulupId, 'ingest', tokenHashle(token), 'filo testi',
    ]);
    const yetki = { Authorization: `Bearer ${token}` };
    const a = await ac('?rol=simulator', yetki);
    const b = await ac('?rol=simulator', yetki);
    const izleyici = await ac('');

    a.send(JSON.stringify(mesaj('A')));
    b.send(JSON.stringify(mesaj('B')));
    await bekle(300);
    esit('mesajlar olduğu gibi yayınlanır', izleyici.gelen.map(idler).sort().join(' '), 'A B');

    const gec = await ac('');
    await bekle(200);
    esit('sonradan gelen izleyici ikisini de görür', idler(gec.gelen[0]), 'A,B');

    await bekle(SESSIZ_MS - 200); // B susar
    a.send(JSON.stringify(mesaj('A')));
    await bekle(300);
    const enGec = await ac('');
    await bekle(200);
    esit('susan B düşer, A kalır', idler(enGec.gelen[0]), 'A');
  } finally {
    await sunucu.kapat();
    await sorgu('delete from kulupler where id = $1', [kulupId]); // token cascade ile gider
  }
}

async function calistir() {
  safMantik();
  await sunucuylaTest();
  console.log(basarisiz === 0 ? '\n[filo] BAŞARILI\n' : `\n[filo] BAŞARISIZ: ${basarisiz} kontrol\n`);
}

calistir()
  .catch((hata) => {
    console.error('[filo] hata:', hata);
    basarisiz++;
  })
  .finally(async () => {
    await dbKapat();
    process.exit(basarisiz === 0 ? 0 : 1);
  });
