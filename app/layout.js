// Fonts come from npm packages and are served by this app itself,
// so no visitor's browser contacts Google (GDPR).
import "@fontsource-variable/manrope";
import "@fontsource/dm-mono/300.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./globals.css";

export const metadata = {
  title: "Cognitive state estimation test",
  description: "Cognitive state estimation testing phase",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
