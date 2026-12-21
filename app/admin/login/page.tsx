import { redirect } from "next/navigation";
import { hasAdminSession } from "@/lib/backend";
import LoginScreen from "@/components/admin/LoginScreen";


export const dynamic = "force-dynamic";








export default async function AdminLoginPage() {
  const session = await hasAdminSession(false);
  if (session) redirect("/admin");

  return <LoginScreen />;
}
