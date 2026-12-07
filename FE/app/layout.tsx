import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Providers } from "./Providers";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "vietnamese"],
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta-sans",
  subsets: ["latin", "vietnamese"],
  display: "swap",
});

// Chỉ tải các icon Material Symbols đang dùng (font đầy đủ ~325KB, bản rút gọn ~17KB).
// Thêm icon mới vào danh sách này, nếu không icon sẽ hiện thành chữ. Google yêu cầu sắp xếp theo ABC.
const MATERIAL_ICON_NAMES = [
  "assignment_add","manage_search","message",
  "account_balance_wallet","add","add_circle","admin_panel_settings","alt_route","alternate_email","arrow_back","arrow_downward",
  "arrow_forward","arrow_upward","article","assignment","attach_file","auto_awesome","auto_stories","badge",
  "bedtime","block","build","business","cable","calendar_month","call","call_split",
  "cancel","check","check_circle","chevron_left","chevron_right","close","cloud_done","code",
  "contact_phone","contact_support","delete","delete_forever","deployed_code","description","docs","domain",
  "done","download","edit","edit_document","edit_note","email","error","error_outline",
  "expand_more","explore","feed","file_download","flag","folder","forward_to_inbox","function",
  "gate","gavel","gpp_maybe","group","groups","handshake","hd","help",
  "highlight","history","home","hourglass_bottom","hourglass_top","id_card","image","inbox",
  "info","insights","inventory_2","key","label","landscape","light","link",
  "list","list_alt","local_shipping","location_off","location_on","lock","logout","manage_accounts",
  "map","mark_email_read","mode","money","monitoring","move","newspaper","note",
  "notes","notification_important","open_in_new","package_2","paid","park","password","pattern",
  "payment","payments","pending_actions","percent","person","person_add","person_off","person_raised_hand",
  "person_search","phone","photo_camera","photo_library","play_circle","portrait","print","progress_activity",
  "publish","query_stats","radio","radio_button_checked","radio_button_unchecked","receipt_long","refresh","report",
  "report_problem","request_quote","resize","route","satellite_alt","schedule","search","search_off",
  "security","send","share","share_location","signature","smartphone","source","start",
  "summarize","support_agent","swap_horiz","tab","table_view","tag","target","task_alt",
  "timeline","timer","title","token","trending_up","trip","tune","update",
  "upload_file","uppercase","verified","verified_user","view_in_ar","visibility","visibility_off","volcano",
  "warehouse","warning","weight",
].sort().join(",");

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0f172a",
};

export const metadata: Metadata = {
  title: "NEXLOG Smart Logistics",
  description: "Giải pháp Logistics & Điều vận Hàng không Toàn diện",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "NEXLOG Driver",
  },
  icons: {
    icon: "/icon-192.png",
    shortcut: "/icon-192.png",
    apple: "/icon-192.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="vi"
      className={`${inter.variable} ${plusJakartaSans.variable} h-full antialiased`}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="manifest" href="/manifest.json" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <link rel="icon" href="/icon-192.png" type="image/png" />
        <link rel="shortcut icon" href="/icon-192.png" type="image/png" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <link
          href={`https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&icon_names=${MATERIAL_ICON_NAMES}&display=swap`}
          rel="stylesheet"
        />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
