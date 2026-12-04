import { useEffect, useState } from "react";

export type Lang = "en" | "bm";

const dict = {
  title: { en: "Malaysia Flood Monitor", bm: "Pemantau Banjir Malaysia" },
  brand: { en: "Flood Monitor", bm: "Pantau Banjir" },
  report: { en: "Report Flood", bm: "Lapor Banjir" },
  radar: { en: "Rain radar", bm: "Radar hujan" },
  radarShort: { en: "Radar", bm: "Radar" },
  staleShort: { en: "Stale", bm: "Lapuk" },
  next: { en: "Next: depth & photo", bm: "Seterusnya: paras & gambar" },
  changeLocation: { en: "Change location", bm: "Tukar lokasi" },
  gauges: { en: "River gauges", bm: "Tolok sungai" },
  showStale: { en: "Show Stale/Faulty Gauges", bm: "Papar Tolok Lapuk/Rosak" },
  warnings: { en: "MET Malaysia warnings", bm: "Amaran MET Malaysia" },
  noWarnings: { en: "No active rain or thunderstorm warnings", bm: "Tiada amaran hujan atau ribut petir aktif" },
  instruction: { en: "Instruction", bm: "Arahan" },
  lastSync: { en: "Last synced", bm: "Kemaskini terakhir" },
  loading: { en: "Loading latest data…", bm: "Memuatkan data terkini…" },
  disclaimer: {
    en: "Community pins are informational estimates, not official alerts. Always follow instructions from NADMA, JPS and MetMalaysia.",
    bm: "Pin komuniti hanyalah anggaran maklumat, bukan amaran rasmi. Sentiasa ikut arahan NADMA, JPS dan MetMalaysia.",
  },
  useGps: { en: "Use my GPS", bm: "Guna GPS saya" },
  crosshair: { en: "Or move the map so the crosshair sits on the flooded spot", bm: "Atau gerakkan peta supaya pemidang bertindih di lokasi banjir" },
  depth: { en: "How deep is the water?", bm: "Setinggi mana air?" },
  submit: { en: "Submit report", bm: "Hantar laporan" },
  photo: { en: "Photo (optional)", bm: "Gambar (pilihan)" },
  notes: { en: "Notes (optional)", bm: "Catatan (pilihan)" },
} as const;
export type Key = keyof typeof dict;
export const t = (lang: Lang, k: Key): string => dict[k][lang];

export const DEPTH_LABEL: Record<string, { en: string; bm: string; hint: string }> = {
  ankle: { en: "Ankle", bm: "Paras Buku Lali", hint: "~10-20 cm" },
  knee: { en: "Knee", bm: "Paras Lutut", hint: "~40-50 cm" },
  waist: { en: "Waist", bm: "Paras Pinggang", hint: "~80-100 cm" },
  impassable: { en: "Impassable", bm: "Jalan Tutup", hint: "road closed / vehicles stuck" },
};

export function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem("lang") === "bm" ? "bm" : "en"));
  useEffect(() => { localStorage.setItem("lang", lang); document.documentElement.lang = lang === "bm" ? "ms" : "en"; }, [lang]);
  return [lang, setLang];
}
