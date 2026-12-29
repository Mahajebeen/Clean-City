import "@fontsource-variable/manrope";
import "./globals.css";
import { Session } from "../components/Session";

export const metadata = {
  title: "CleanCity",
  description: "Report garbage with a photo or your voice, and track it until the site is clean.",
};
export const viewport = { width: "device-width", initialScale: 1, themeColor: "#0b2545" };

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body><Session>{children}</Session></body>
    </html>
  );
}
