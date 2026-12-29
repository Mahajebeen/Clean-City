export async function api(path, { method = "GET", json, form } = {}) {
  let reply;
  try {
    reply = await fetch(`/api${path}`, {
      method,
      headers: json ? { "Content-Type": "application/json" } : undefined,
      body: json ? JSON.stringify(json) : form,
    });
  } catch {
    throw new Error("No connection. Check your internet and try again.");
  }
  const data = await reply.json().catch(() => null);
  if (!reply.ok) {
    throw new Error(data?.error || "The server is starting up. Wait a minute, then try again.");
  }
  return data;
}

// Phone photos are often 5 MB or more. Shrink before upload.
export async function shrink(file) {
  try {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    return blob || file;
  } catch {
    return file;
  }
}

export function locate() {
  return new Promise((done, fail) => {
    if (!navigator.geolocation) return fail(new Error("This browser cannot share a location."));
    navigator.geolocation.getCurrentPosition(
      (p) => done({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => fail(new Error("Location is off. Allow it in the browser, or tap the map instead.")),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

export const STATUS = {
  submitted: "Received",
  assigned: "Worker assigned",
  resolved: "Cleaned, please confirm",
  confirmed: "Closed",
  reopened: "Open again",
};

// Steps that have not happened yet, as shown on the road.
export const AHEAD = {
  assigned: "Worker gets assigned",
  resolved: "Site gets cleaned",
  confirmed: "You confirm it is clean",
};

/** "in 5 hours", "2 days ago" */
export function fromNow(iso) {
  const hours = (new Date(iso) - Date.now()) / 3600000;
  const words = new Intl.RelativeTimeFormat("en", { numeric: "always" });
  if (Math.abs(hours) < 1) return words.format(Math.trunc(hours * 60), "minute");
  if (Math.abs(hours) < 48) return words.format(Math.round(hours), "hour");
  return words.format(Math.round(hours / 24), "day");
}

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const when = (iso) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
