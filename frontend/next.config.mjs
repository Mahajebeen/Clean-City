if (process.env.NETLIFY && !process.env.BACKEND_URL) {
  throw new Error("Set BACKEND_URL in Netlify to the backend address, such as https://cleancity-api.onrender.com");
}
const backend = (process.env.BACKEND_URL || "http://127.0.0.1:5000").replace(/\/+$/, "");

export default {
  // The browser only talks to this site; /api is passed on to Flask.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};
