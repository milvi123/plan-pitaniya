function redirect(path, cookie) {
  const headers = { Location: path, "Cache-Control": "no-store" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return new Response(null, { status: 303, headers });
}

async function readFields(request) {
  if (!request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) return null;
  if (Number(request.headers.get("Content-Length")) > 24000) return null;
  if (!request.body) return new URLSearchParams();
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let content = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new URLSearchParams(content + decoder.decode());
    length += value.byteLength;
    if (length > 24000) {
      await reader.cancel();
      return null;
    }
    content += decoder.decode(value, { stream: true });
  }
}

const protectedPaths = new Set(["/catalog", "/catalog/save", "/catalog/delete", "/catalog/examples", "/menu", "/menu/save", "/menu/random", "/purchases", "/account", "/logout"]);
const catalogMessages = {
  saved: "Блюдо сохранено.",
  deleted: "Блюдо удалено. Меню и список покупок обновлены.",
  examples: "Примеры добавлены. Теперь можно заполнить меню недели.",
  "no-examples": "Примеры уже есть в каталоге или достигнут предел в 200 блюд.",
};

async function readPage(path, url, db, account) {
  if (path === "/") return homePage(account);
  if (path === "/login" || path === "/register") return account ? redirect("/menu") : authPage(path === "/register");
  if (!["/catalog", "/menu", "/purchases", "/account"].includes(path)) {
    return layout("Страница не найдена", path, pageHeading("Страница не найдена", '<a href="/">Вернуться на главную</a>'), account, 404);
  }
  const planner = await readPlanner(db, account.id);
  if (path === "/catalog") {
    const draft = planner.dishes.find(dish => dish.id === url.searchParams.get("edit"));
    const code = url.searchParams.get("status");
    const message = Object.hasOwn(catalogMessages, code) ? catalogMessages[code] : "";
    return catalogPage(account, planner, draft, message);
  }
  if (path === "/menu") {
    return menuPage(account, planner, url.searchParams.get("status") === "random" ? "Меню на неделю заполнено." : "");
  }
  return path === "/purchases" ? purchasesPage(account, planner) : accountPage(account, planner);
}

async function handlePost(request, path, url, env) {
  if (request.headers.get("Origin") !== url.origin) return new Response("Forbidden", { status: 403 });
  if (path === "/logout") return submitLogout(request, env.DB);
  const fields = await readFields(request);
  if (!fields) return new Response("Invalid form", { status: 400 });
  if (path === "/register" || path === "/login") return submitAuth(request, fields, env, path === "/register");

  const db = env.DB;
  const account = await signedInAccount(request, db);
  if (!account) return redirect("/login");
  const id = account.id;
  if (path === "/catalog/save") {
    const result = await saveDish(db, id, fields);
    if (result.error) return catalogPage(account, await readPlanner(db, id), result.draft, result.error, true);
    return redirect("/catalog?status=saved");
  }
  if (path === "/catalog/delete") {
    await db.prepare("DELETE FROM dishes WHERE account_id = ? AND id = ?").bind(id, fields.get("id") ?? "").run();
    return redirect("/catalog?status=deleted");
  }
  if (path === "/catalog/examples") {
    const added = await addExampleDishes(db, id);
    return redirect("/catalog?status=" + (added ? "examples" : "no-examples"));
  }
  if (path === "/menu/save") {
    const error = await setMeal(db, id, fields);
    if (error) return menuPage(account, await readPlanner(db, id), error, true);
    return redirect("/menu#day-" + fields.get("day"));
  }
  if (path === "/menu/random") {
    const planner = await readPlanner(db, id);
    if (!await fillRandomWeek(db, id, planner.dishes)) {
      return menuPage(account, planner, "Недостаточно блюд. Добавьте в каталог хотя бы 7 блюд.", true);
    }
    return redirect("/menu?status=random");
  }
  return new Response("Method not allowed", { status: 405 });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && Object.hasOwn(assets, path)) {
      const { type, data } = assets[path];
      return new Response(Uint8Array.from(atob(data), byte => byte.charCodeAt(0)), {
        headers: { "Content-Type": type, "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" },
      });
    }
    try {
      if (request.method === "POST") return await handlePost(request, path, url, env);
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      if (path === "/favicon.ico") return new Response(null, { status: 204 });
      const account = await signedInAccount(request, env.DB);
      if (protectedPaths.has(path) && !account) return redirect("/login");
      return await readPage(path, url, env.DB, account);
    } catch (error) {
      console.error("Planner request failed", error.message);
      return layout("Попробуйте ещё раз", path, pageHeading("Не удалось открыть страницу", '<a href="/">Вернуться на главную</a>'), null, 503);
    }
  },
};
