import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const DEMO_PASSWORD = "Demo@1234";

const ACCOUNTS: Array<{ email: string; full_name: string; role: string; dept?: string; ward?: number }> = [
  { email: "admin@scnms.in", full_name: "City Administrator", role: "super_admin" },
  { email: "commissioner@scnms.in", full_name: "City Commissioner", role: "commissioner" },
  { email: "water.head@scnms.in", full_name: "Water Dept Head", role: "department_head", dept: "WTR" },
  { email: "power.head@scnms.in", full_name: "Electricity Dept Head", role: "department_head", dept: "ELE" },
  { email: "controller@scnms.in", full_name: "Operations Controller", role: "operations_controller" },
  { email: "field@scnms.in", full_name: "Field Officer Ravi", role: "field_officer", dept: "PWD", ward: 1 },
  { email: "engineer@scnms.in", full_name: "Maintenance Engineer Suresh", role: "maintenance_engineer", dept: "WTR" },
  { email: "iot@scnms.in", full_name: "IoT Administrator", role: "iot_admin" },
  { email: "analyst@scnms.in", full_name: "Data Analyst", role: "data_analyst" },
  { email: "citizen@scnms.in", full_name: "Citizen Lakshmi", role: "citizen", ward: 1 },
];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const results: Array<{ email: string; status: string }> = [];

    for (const acct of ACCOUNTS) {
      // check existing profile by email
      const { data: existing } = await supabase
        .from("profiles")
        .select("id")
        .eq("email", acct.email)
        .maybeSingle();

      if (existing) {
        results.push({ email: acct.email, status: "exists" });
        continue;
      }

      // create the auth user; email confirmation is off in this project
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: acct.email,
        password: DEMO_PASSWORD,
        email_confirm: true,
      });

      let userId: string;
      if (createErr) {
        // user may exist in auth.users but without a profile row
        const { data: listData } = await supabase.auth.admin.listUsers();
        const found = listData?.users?.find((u: { email?: string }) => u.email === acct.email);
        if (!found) {
          results.push({ email: acct.email, status: `error: ${createErr.message}` });
          continue;
        }
        userId = found.id;
      } else {
        userId = created!.user!.id;
      }

      let deptId: string | null = null;
      let wardId: string | null = null;
      if (acct.dept) {
        const { data: dept } = await supabase.from("departments").select("id").eq("code", acct.dept).maybeSingle();
        deptId = dept?.id ?? null;
      }
      if (acct.ward) {
        const { data: ward } = await supabase.from("wards").select("id").eq("ward_number", acct.ward).maybeSingle();
        wardId = ward?.id ?? null;
      }

      const { error: profileErr } = await supabase.from("profiles").upsert({
        id: userId,
        email: acct.email,
        full_name: acct.full_name,
        role: acct.role,
        department_id: deptId,
        ward_id: wardId,
        is_active: true,
      });

      results.push({
        email: acct.email,
        status: profileErr ? `profile error: ${profileErr.message}` : "created",
      });
    }

    return new Response(JSON.stringify({ password: DEMO_PASSWORD, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
