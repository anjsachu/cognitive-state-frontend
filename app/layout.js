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
