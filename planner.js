const meals = { breakfast: "Завтрак", lunch: "Обед", dinner: "Ужин" };
const days = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const mealKeys = Object.keys(meals);
const dishLimit = 200;
const exampleDishes = [
  ["oats", "Овсянка с яблоком", "breakfast", ["овсяные хлопья", "молоко", "яблоко", "корица"]],
  ["omelette", "Омлет с помидорами", "breakfast", ["яйца", "помидоры", "молоко", "сыр"]],
  ["syrniki", "Сырники со сметаной", "breakfast", ["творог", "яйца", "мука", "сметана"]],
  ["soup", "Чечевичный суп", "lunch", ["чечевица", "морковь", "лук", "помидоры"]],
  ["chicken", "Курица с рисом", "lunch", ["куриное филе", "рис", "морковь", "лук"]],
  ["buckwheat", "Гречка с грибами", "lunch", ["гречка", "шампиньоны", "лук", "морковь"]],
  ["pasta", "Паста с томатами", "dinner", ["макароны", "помидоры", "чеснок", "сыр"]],
  ["salad", "Салат с нутом", "dinner", ["нут", "огурцы", "помидоры", "оливковое масло"]],
  ["fish", "Запечённая рыба с картофелем", "dinner", ["рыбное филе", "картофель", "лимон", "укроп"]],
];
const ingredientKey = value => value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("ru");
const assignmentSql = "INSERT INTO menu (account_id, day, meal, dish_id) VALUES (?, ?, ?, ?) " +
  "ON CONFLICT(account_id, day, meal) DO UPDATE SET dish_id = excluded.dish_id";

async function readPlanner(db, accountId) {
  const [catalog, schedule] = await db.batch([
    db.prepare("SELECT id, name, meal, ingredients FROM dishes WHERE account_id = ? ORDER BY name, id").bind(accountId),
    db.prepare("SELECT day, meal, dish_id FROM menu WHERE account_id = ?").bind(accountId),
  ]);
  const dishes = catalog.results.map(dish => ({ ...dish, ingredients: JSON.parse(dish.ingredients) }));
  return { dishes, assignments: schedule.results };
}

function shoppingList({ dishes, assignments }) {
  const byId = new Map(dishes.map(dish => [dish.id, dish]));
  const totals = new Map();
  for (const assignment of assignments) {
    const dish = byId.get(assignment.dish_id);
    if (!dish) continue;
    for (const item of dish.ingredients) {
      const key = ingredientKey(item);
      if (!totals.has(key)) totals.set(key, { name: key, count: 0 });
      totals.get(key).count++;
    }
  }
  return [...totals.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

async function saveDish(db, id, fields) {
  const dish = fields.get("id") ?? "";
  const name = (fields.get("name") ?? "").trim().replace(/\s+/gu, " ");
  const meal = fields.get("meal") ?? "breakfast";
  const input = fields.get("ingredients") ?? "";
  const ingredients = [...new Set(input.split(/[,\n]+/).map(ingredientKey).filter(Boolean))];
  if (!name || name.length > 70 || !Object.hasOwn(meals, meal) || !ingredients.length ||
      ingredients.length > 30 || ingredients.some(item => item.length > 60)) {
    return { error: "Укажите название, тип блюда и до 30 ингредиентов. Название ингредиента может содержать до 60 символов.",
      draft: { id: dish, name, meal, ingredients: input } };
  }
  const value = JSON.stringify(ingredients);
  if (dish) {
    const result = await db.prepare("UPDATE dishes SET name = ?, meal = ?, ingredients = ? WHERE account_id = ? AND id = ?")
      .bind(name, meal, value, id, dish).run();
    return result.meta.changes ? {} : { error: "Блюдо уже удалено или недоступно." };
  }
  const result = await db.prepare(
    "INSERT INTO dishes (id, account_id, name, meal, ingredients) SELECT ?, ?, ?, ?, ? " +
    "WHERE (SELECT COUNT(*) FROM dishes WHERE account_id = ?) < ?",
  ).bind(crypto.randomUUID(), id, name, meal, value, id, dishLimit).run();
  return result.meta.changes ? {} : { error: "В каталоге может быть до 200 блюд.", draft: { name, meal, ingredients: input } };
}

async function addExampleDishes(db, accountId) {
  const { dishes } = await readPlanner(db, accountId);
  const existing = new Set(dishes.map(dish => dish.meal + ":" + ingredientKey(dish.name)));
  const candidates = exampleDishes.filter(([, name, meal]) => !existing.has(meal + ":" + ingredientKey(name)));
  if (!candidates.length) return false;
  const results = await db.batch(candidates.map(([key, name, meal, ingredients]) => db.prepare(
    "INSERT INTO dishes (id, account_id, name, meal, ingredients) SELECT ?, ?, ?, ?, ? " +
    "WHERE (SELECT COUNT(*) FROM dishes WHERE account_id = ?) < ? " +
    "AND NOT EXISTS (SELECT 1 FROM dishes WHERE account_id = ? AND meal = ? AND name = ?) " +
    "ON CONFLICT(id) DO NOTHING",
  ).bind("example:" + accountId + ":" + key, accountId, name, meal, JSON.stringify(ingredients),
    accountId, dishLimit, accountId, meal, name)));
  return results.some(result => result.meta.changes > 0);
}

async function setMeal(db, id, fields) {
  const day = fields.get("day") ?? "";
  const meal = fields.get("meal") ?? "";
  const dish = fields.get("dish") ?? "";
  if (!/^[0-6]$/.test(day) || !Object.hasOwn(meals, meal)) return "Выберите день и приём пищи.";
  if (!dish) {
    await db.prepare("DELETE FROM menu WHERE account_id = ? AND day = ? AND meal = ?").bind(id, Number(day), meal).run();
    return "";
  }
  const result = await db.prepare(assignmentSql.replace("VALUES (?, ?, ?, ?)", "SELECT ?, ?, ?, id FROM dishes WHERE account_id = ? AND id = ?"))
    .bind(id, Number(day), meal, id, dish).run();
  return result.meta.changes ? "" : "Это блюдо больше недоступно. Выберите другое.";
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [result[i], result[other]] = [result[other], result[i]];
  }
  return result;
}

async function fillRandomWeek(db, accountId, dishes) {
  if (dishes.length < 7) return false;
  const statements = [];
  for (const meal of mealKeys) {
    const matching = dishes.filter(dish => dish.meal === meal);
    const pool = matching.length ? matching : dishes;
    let remaining = [];
    for (let day = 0; day < days.length; day++) {
      if (!remaining.length) remaining = shuffle(pool);
      const dish = remaining.pop();
      statements.push(db.prepare(assignmentSql).bind(accountId, day, meal, dish.id));
    }
  }
  await db.batch(statements);
  return true;
}
