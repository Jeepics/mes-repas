// Transport de la liste partagée : Firebase Realtime Database en REST, sans bibliothèque.
import * as L from "./logic.js";

// L'adresse est publique ; les règles de la base n'ouvrent que les foyers dont on connaît l'identifiant.
const DB = "https://mes-repas-865c9-default-rtdb.europe-west1.firebasedatabase.app";

export async function connect(key, onRecords, onStatus) {
  // En test, une autre pièce : même scanné avec un vrai code, on ne modifie pas le vrai foyer.
  const room = await L.roomOf(location.pathname.includes("/test/") ? `test|${key}` : key);
  const base = `${DB}/foyer/${room}`;
  const stream = new EventSource(`${base}.json`);
  const receive = async e => {
    const { path, data } = JSON.parse(e.data);
    const values = path === "/" ? Object.values(data ?? {}) : [data];
    onStatus(true);
    onRecords((await Promise.all(values.filter(v => typeof v === "string").map(v => L.unseal(key, v)))).filter(Boolean));
  };
  stream.addEventListener("put", receive);
  stream.addEventListener("patch", receive);
  stream.onerror = () => onStatus(false);  // EventSource se reconnecte tout seul
  return {
    close: () => stream.close(),
    async send(record) {
      const item = await L.itemOf(key, L.recordId(record));
      const r = await fetch(`${base}/${item}.json`, { method: "PUT", body: JSON.stringify(await L.seal(key, record)) });
      if (!r.ok) throw new Error("envoi refusé");
    },
  };
}
