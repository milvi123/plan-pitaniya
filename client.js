for (const form of document.querySelectorAll("form[data-slot]")) {
  form.querySelector(".slot-save").hidden = true;
  form.querySelector("select").addEventListener("change", () => form.requestSubmit());
}
