"use strict";
const $ = id => document.getElementById(id);
let accounts = [], reviewed = new Set(), currentPage = 0, generation = 0;
const pageSize = 50;
const maxBytes = 30 * 1024 * 1024;

function visibleAccounts() {
  const query = $("search").value.trim().replace(/^@/, "").toLowerCase();
  return accounts.filter(name => name.includes(query) && (!$("hide-reviewed").checked || !reviewed.has(name)));
}
function render() {
  const visible = visibleAccounts();
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  currentPage = Math.min(currentPage, pages - 1);
  $("accounts").replaceChildren();
  for (const name of visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize)) {
    const row = document.createElement("li");
    const title = document.createElement("span");
    title.className = "username";
    title.textContent = "@" + name;
    const link = document.createElement("a");
    link.className = "profile";
    link.href = "https://www.instagram.com/" + encodeURIComponent(name) + "/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open profile";
    link.setAttribute("aria-label", "Open Instagram profile for " + name);
    const label = document.createElement("label");
    label.className = "review";
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = reviewed.has(name);
    check.setAttribute("aria-label", "Mark " + name + " reviewed");
    check.addEventListener("change", () => {
      if (check.checked) reviewed.add(name); else reviewed.delete(name);
      render();
    });
    label.append(check, "Reviewed");
    row.append(title, link, label);
    $("accounts").append(row);
  }
  $("visible-count").textContent = visible.length + " shown · " + reviewed.size + " reviewed";
  $("page").textContent = "Page " + (currentPage + 1) + " of " + pages;
  $("previous").disabled = currentPage === 0;
  $("next").disabled = currentPage + 1 >= pages;
  $("download").disabled = visible.length === 0;
  if (!visible.length) {
    const row = document.createElement("li");
    row.textContent = accounts.length ? "No accounts match these filters." : "Everyone you follow is in your followers export.";
    $("accounts").append(row);
  }
}
async function read(file, kind) {
  if (!file || file.size > maxBytes) throw new Error("Choose JSON files under 30 MB each.");
  let data;
  try { data = JSON.parse(await file.text()); }
  catch (_) { throw new Error(file.name + ": could not read JSON. Extract the ZIP and choose the JSON files."); }
  return Followback.parse(data, kind);
}
$("import").addEventListener("submit", async event => {
  event.preventDefault();
  const token = ++generation;
  $("results").hidden = true;
  accounts = [];
  reviewed.clear();
  $("status").textContent = "Reading files...";
  const followerFiles = [...$("followers").files];
  const followingFile = $("following").files[0];
  try {
    if (!followerFiles.length || !followingFile) throw new Error("Select both followers and following files.");
    if (followerFiles.reduce((sum, file) => sum + file.size, followingFile.size) > maxBytes) {
      throw new Error("Select only followers and following JSON files, up to 30 MB total.");
    }
    const followers = new Set();
    for (const file of followerFiles) {
      for (const name of await read(file, "followers")) followers.add(name);
    }
    const following = await read(followingFile, "following");
    if (token !== generation) return;
    accounts = Followback.difference(followers, following);
    currentPage = 0;
    $("search").value = "";
    $("hide-reviewed").checked = false;
    $("counts").textContent = followers.size + " followers · " + following.size + " following · " + accounts.length + " not following back";
    $("status").textContent = "Comparison complete. Include all follower files to avoid missing followers.";
    $("results").hidden = false;
    render();
  } catch (error) {
    if (token === generation) $("status").textContent = error.message;
  }
});
$("clear").addEventListener("click", () => {
  generation++;
  accounts = [];
  reviewed.clear();
  $("import").reset();
  $("accounts").replaceChildren();
  $("counts").textContent = "";
  $("results").hidden = true;
  $("status").textContent = "Data cleared from this tab.";
});
for (const id of ["search", "hide-reviewed"]) {
  $(id).addEventListener("input", () => { currentPage = 0; render(); });
}
$("previous").addEventListener("click", () => { currentPage--; render(); });
$("next").addEventListener("click", () => { currentPage++; render(); });
$("download").addEventListener("click", () => {
  const names = visibleAccounts();
  const url = URL.createObjectURL(new Blob([names.map(name => "@" + name).join("\n") + "\n"], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "instagram-not-following-back.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
