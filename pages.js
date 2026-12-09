function h(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

const navigation = [["/catalog", "Блюда"], ["/menu", "Меню недели"], ["/purchases", "Покупки"]];

function layout(title, path, body, account = null, status = 200) {
  const nav = account ? navigation.map(([href, label]) => `<a href="${href}"${path === href ? ' aria-current="page"' : ""}>${label}</a>`).join("") : "";
  const profile = account ? '<a class="profile-link" href="/account">Личный кабинет</a>' : '<a class="profile-link" href="/login">Войти</a>';
  return new Response(`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#f7f4e9">
<title>${h(title)} | Планировщик питания</title>
<link rel="stylesheet" href="/style.css"><script src="/client.js" defer></script>
</head><body>
<a class="skip" href="#main">К содержанию</a>
<header class="header"><div class="wrap header-inner">
<a href="/" class="brand"><span class="brand-mark" aria-hidden="true">✦</span>Планировщик питания</a>
${nav ? `<nav aria-label="Разделы">${nav}</nav>` : ""}${profile}
</div></header>
<main id="main" class="wrap">${body}</main>
<footer class="wrap footer">Меню на неделю и список покупок</footer>
</body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; base-uri 'none'; script-src 'self'; style-src 'self'; form-action 'self'; frame-ancestors 'self'",
    },
  });
}

function notice(text, error = false) {
  if (!text) return "";
  return `<p class="notice${error ? " error" : ""}" role="${error ? "alert" : "status"}">${h(text)}</p>`;
}

function pageHeading(title, copy, extra = "") {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${copy}</p></div>${extra}</div>`;
}

function homePage(account) {
  const actions = account
    ? '<a class="button" href="/menu">Открыть меню</a><a class="button outline" href="/catalog">Каталог блюд</a>'
    : '<a class="button" href="/register">Создать аккаунт</a><a class="button outline" href="/login">Войти</a>';
  return layout("Главная", "/", `<section class="hero">
    <div class="hero-copy"><h1>Планировщик<br>питания на неделю</h1>
    <p>Выберите блюда на завтрак, обед и ужин. Список продуктов соберётся по вашему меню.</p>
    <div class="actions">${actions}</div></div>
    <div class="hero-photo"><img src="/hero.jpg" alt="Овощное блюдо с зеленью" width="1000" height="1000"></div>
  </section>
  <div class="overview">
    <section><h2>Каталог блюд</h2><p>Храните названия и ингредиенты любимых блюд.</p></section>
    <section><h2>Меню недели</h2><p>Распределите блюда по дням или заполните меню случайно.</p></section>
    <section><h2>Покупки</h2><p>Откройте общий список продуктов для назначенных блюд.</p></section>
  </div>`, account);
}

function authPage(register, email = "", error = "", status = 200) {
  const title = register ? "Создайте аккаунт" : "Вход в планировщик";
  const action = register ? "/register" : "/login";
  return layout(title, action, `<section class="auth-layout">
    <div class="card auth-card">
      <h1>${title}</h1><p>${register ? "Каталог и меню будут доступны после входа." : "Войдите, чтобы продолжить планировать неделю."}</p>
      ${notice(error, true)}
      <form class="fields" action="${action}" method="post">
        <label>Электронная почта<input type="email" name="email" autocomplete="username" maxlength="254" value="${h(email)}" required></label>
        <label>Пароль<input type="password" name="password" autocomplete="${register ? "new-password" : "current-password"}" maxlength="128"${register ? ' minlength="8"' : ""} required></label>
        ${register ? '<p class="muted hint">От 8 символов</p>' : ""}
        <button type="submit">${register ? "Зарегистрироваться" : "Войти"}</button>
      </form>
      <p class="switch">${register ? 'Уже есть аккаунт? <a href="/login">Войти</a>' : 'Впервые здесь? <a href="/register">Зарегистрироваться</a>'}</p>
    </div><div class="auth-photo" aria-hidden="true"></div>
  </section>`, null, status);
}

function options(entries, current) {
  return entries.map(([value, name]) =>
    `<option value="${h(value)}"${value === current ? " selected" : ""}>${h(name)}</option>`).join("");
}

function dishForm(draft) {
  const editing = Boolean(draft?.id);
  const ingredients = Array.isArray(draft?.ingredients) ? draft.ingredients.join(", ") : draft?.ingredients;
  return `<section class="card dish-form" id="dish-form"><h2>${editing ? "Редактировать блюдо" : "Новое блюдо"}</h2>
    <form class="fields" action="/catalog/save" method="post">
      ${editing ? `<input type="hidden" name="id" value="${h(draft.id)}">` : ""}
      <label>Название<input name="name" maxlength="70" value="${h(draft?.name)}" placeholder="Например, овсянка с яблоком" required></label>
      <label>Тип блюда<select name="meal">${options(Object.entries(meals), draft?.meal ?? "breakfast")}</select></label>
      <label>Ингредиенты<textarea name="ingredients" rows="4" maxlength="2000" placeholder="Овсянка, яблоко, молоко" required>${h(ingredients)}</textarea></label>
      <p class="muted hint">Разделяйте названия запятыми или переносами строк.</p>
      <div class="actions"><button type="submit">${editing ? "Сохранить блюдо" : "Добавить блюдо"}</button>
      ${editing ? '<a href="/catalog" class="button outline">Отмена</a>' : ""}</div>
    </form></section>`;
}

function catalogPage(account, planner, draft = null, message = "", error = false) {
  const { dishes, assignments } = planner;
  const groups = mealKeys.map(meal => {
    const items = dishes.filter(dish => dish.meal === meal);
    if (!items.length) return "";
    return `<section class="catalog-group"><h2>${meals[meal]}</h2>${items.map(dish => {
      const count = assignments.filter(item => item.dish_id === dish.id).length;
      return `<article class="card dish"><div><h3>${h(dish.name)}</h3><p>${h(dish.ingredients.join(", "))}</p></div>
        <div class="dish-actions"><a class="button compact outline" href="/catalog?edit=${h(dish.id)}#dish-form">Изменить</a>
        <details><summary>Удалить</summary><form action="/catalog/delete" method="post" class="delete-form">
        <p>Удалить «${h(dish.name)}»?${count ? " Оно исчезнет из меню и списка покупок." : ""}</p>
        <input type="hidden" name="id" value="${h(dish.id)}"><button type="submit" class="danger compact">Подтвердить удаление</button>
        </form></details></div></article>`;
    }).join("")}</section>`;
  }).join("");
  const examples = `<form action="/catalog/examples" method="post">
    <button class="outline" type="submit">Добавить примеры</button></form>`;
  return layout("Каталог блюд", "/catalog", pageHeading("Каталог блюд", "Добавляйте блюда и указывайте, какие продукты для них нужны.", examples) +
    notice(message, error) + `<div class="catalog-layout">${dishForm(draft)}<div class="catalog-list">
      ${groups || '<div class="card empty"><h2>Начните с готовых блюд</h2><p>Нажмите «Добавить примеры», чтобы загрузить девять блюд с ингредиентами для завтрака, обеда и ужина. Своё блюдо можно добавить через форму.</p></div>'}
    </div></div>`, account, error ? 400 : 200);
}

function purchaseRows(items) {
  return items.length ? `<table class="purchase-table"><thead><tr><th scope="col">Ингредиент</th><th scope="col">Упоминания</th></tr></thead>
    <tbody>${items.map(item => `<tr data-ingredient="${h(item.name)}"><td>${h(item.name)}</td><td><span class="counter">${item.count}</span></td></tr>`).join("")}</tbody></table>`
    : '<p class="muted empty-message">Список пуст. Выберите блюда в меню недели.</p>';
}

function menuPage(account, planner, message = "", error = false) {
  const { dishes, assignments } = planner;
  const selected = new Map(assignments.map(item => [item.day + "/" + item.meal, item.dish_id]));
  const orderByMeal = Object.fromEntries(mealKeys.map(meal => [meal,
    [...dishes.filter(dish => dish.meal === meal), ...dishes.filter(dish => dish.meal !== meal)].map(dish => [dish.id, dish.name])]));
  const randomForm = '<form class="random-form" action="/menu/random" method="post"><button type="submit">Случайное меню</button></form>';
  const week = days.map((name, day) => `<section class="day-row" id="day-${day}" aria-label="${name}">
    <h2>${name}</h2>${mealKeys.map(meal => {
      const value = selected.get(day + "/" + meal);
      return `<form class="meal-cell${value ? " filled" : ""}" method="post" action="/menu/save" data-slot>
        <input type="hidden" name="day" value="${day}"><input type="hidden" name="meal" value="${meal}">
        <label for="meal-${day}-${meal}">${meals[meal]}</label>
        <select id="meal-${day}-${meal}" name="dish" aria-label="${name}, ${meals[meal]}"${dishes.length ? "" : " disabled"}>
          <option value="">Не выбрано</option>${options(orderByMeal[meal], value)}</select>
        <button type="submit" class="compact outline slot-save"${dishes.length ? "" : " disabled"}>Сохранить</button>
      </form>`;
    }).join("")}</section>`).join("");
  const caption = dishes.length
    ? `Заполнено ${assignments.length} из 21. Выберите блюдо в нужной ячейке.`
    : 'Сначала добавьте блюда в <a href="/catalog">каталог</a>.';
  return layout("Меню недели", "/menu", pageHeading("Меню недели", caption, randomForm) +
    notice(message, error) + `<div class="week" id="week">${week}</div>
    <section class="card inline-purchases"><div class="heading-line"><h2>Список покупок</h2><a href="/purchases">Открыть список</a></div>
      ${purchaseRows(shoppingList(planner))}</section>`, account, error ? 400 : 200);
}

function purchasesPage(account, planner) {
  return layout("Покупки", "/purchases", pageHeading("Список покупок",
    "Упоминания показывают, в скольких назначенных блюдах нужен продукт.",
    '<a class="button outline" href="/menu">Изменить меню</a>') +
    `<section class="card purchases">${purchaseRows(shoppingList(planner))}</section>`, account);
}

function accountPage(account, planner) {
  return layout("Личный кабинет", "/account", pageHeading("Личный кабинет", "Ваш каталог и меню сохраняются в аккаунте.") +
    `<section class="card account"><h2>Аккаунт</h2><dl><div><dt>Электронная почта</dt><dd>${h(account.email)}</dd></div>
    <div><dt>Блюд в каталоге</dt><dd>${planner.dishes.length}</dd></div>
    <div><dt>Приёмов пищи заполнено</dt><dd>${planner.assignments.length} из 21</dd></div></dl>
    <form method="post" action="/logout"><button type="submit" class="outline">Выйти</button></form></section>`, account);
}
