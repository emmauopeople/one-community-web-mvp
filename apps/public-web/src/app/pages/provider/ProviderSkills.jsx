import { t, te, useLocale } from "../../../i18n/index.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import appLogo from "../../../assets/images/appLogo.png";
import { skillsApi } from "../../api/skills.api";
import SkillMediaUploader from "../../components/SkillMediaUploader";
import { useAuth } from "../../state/auth.store.jsx";
import { api } from "../../api/client.js";
import { CATEGORY_OPTIONS } from "../../../serviceCategories.js";
const empty = {
  title: "",
  category: "",
  tags: "",
  description: "",
  country: "",
  region: "",
  city: "",
  area: "",
  lat: "",
  lng: "",
};
export default function ProviderSkills() {
  useLocale();
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [linkStatus, setLinkStatus] = useState("");
  const publicLink = user?.id ? new URL(`/providers/${user.id}`, window.location.origin).href : "";
  const titleRef = useRef(null);
  const listTitleRef = useRef(null);
  const [view, setView] = useState("list");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (view === "form") titleRef.current?.focus();
    else listTitleRef.current?.focus();
  }, [view]);
  const backToSkills = () => {
    if (!saving) {
      setView("list");
      clearNotice();
    }
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [skills, setSkills] = useState([]);
  const [loading, setLoading] = useState(true);

  // Notices (error=orange, success=green)
  const [notice, setNotice] = useState({
    type: "",
    text: "",
  });
  const showError = (text) =>
    setNotice({
      type: "error",
      text,
    });
  const showSuccess = (text) =>
    setNotice({
      type: "success",
      text,
    });
  const clearNotice = () =>
    setNotice({
      type: "",
      text: "",
    });
  const noticeClass =
    notice.type === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : notice.type === "error"
        ? "border-orange-200 bg-orange-50 text-orange-700"
        : "";

  // Category UI
  const [categorySelect, setCategorySelect] = useState("");
  const [categoryOther, setCategoryOther] = useState("");
  const resolvedCategory = useMemo(() => {
    if (categorySelect === "__other__") return categoryOther.trim();
    return categorySelect.trim();
  }, [categorySelect, categoryOther]);

  // Form state
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(empty);
  const [profileLocation, setProfileLocation] = useState(null);
  const [locationReady, setLocationReady] = useState(false);
  useEffect(() => {
    api
      .get("/provider/profile")
      .then(({ data }) => {
        const profile = data.profile;
        const ready = Boolean(
          profile.gps_consent_at &&
          !profile.gps_consent_withdrawn_at &&
          profile.operating_location,
        );
        setLocationReady(ready);
        setProfileLocation(profile.operating_location);
        if (ready)
          setForm((current) => ({
            ...current,
            ...profile.operating_location,
          }));
      })
      .catch(() => showError("Unable to load operating location."));
  }, []);
  const load = async () => {
    setLoading(true);
    try {
      const data = await skillsApi.providerList();
      setSkills(data.skills || []);
    } catch (e) {
      showError(
        e?.response?.data?.error || e?.message || "Failed to load skills.",
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startCreate = () => {
    setView("form");
    setEditingId(null);
    setForm({
      ...empty,
      ...profileLocation,
    });
    setCategorySelect("");
    setCategoryOther("");
    clearNotice();
  };
  const startEdit = (s) => {
    setView("form");
    setEditingId(s.id);
    setForm({
      title: s.title || "",
      category: s.category || "",
      tags: s.tags || "",
      description: s.description || "",
      country: s.country || "",
      region: s.region || "",
      city: s.city || "",
      area: s.area || "",
      lat: s.lat != null ? String(s.lat) : "",
      lng: s.lng != null ? String(s.lng) : "",
    });
    const known = CATEGORY_OPTIONS.some((o) => o.value === (s.category || ""));
    if (known) {
      setCategorySelect(s.category || "");
      setCategoryOther("");
    } else {
      setCategorySelect("__other__");
      setCategoryOther(s.category || "");
    }
    clearNotice();
  };
  const save = async () => {
    clearNotice();
    if (!form.title.trim()) return showError("Title is required.");
    if (!resolvedCategory) return showError("Category is required.");
    if (categorySelect === "__other__" && categoryOther.trim().length < 2) {
      return showError("Please enter a category name (at least 2 characters).");
    }
    if (!form.description.trim()) return showError("Description is required.");
    if (!form.country.trim() || !form.region.trim() || !form.city.trim()) {
      return showError("Country, region, and city are required.");
    }
    const latNum = Number(form.lat);
    const lngNum = Number(form.lng);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      return showError(
        "Complete your operating location in provider settings first.",
      );
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        locationSource: editingId ? form.locationSource : "provider_profile",
        category: resolvedCategory,
        lat: latNum,
        lng: lngNum,
      };
      if (editingId) {
        await skillsApi.providerUpdate(editingId, payload);
        showSuccess("✅ Skill updated.");
      } else {
        const created = await skillsApi.providerCreate(payload);
        const newId = created.skill?.id || null;
        setEditingId(newId);
        showSuccess("✅ Skill created. Now upload up to 3 images below.");
      }
      await load();
    } catch (e) {
      showError(e?.response?.data?.error || e?.message || "Save failed.");
    } finally {
      setSaving(false);
    }
  };
  const remove = async (id) => {
    clearNotice();
    try {
      await skillsApi.providerDelete(id);
      showSuccess("✅ Skill deleted.");
      if (editingId === id) setEditingId(null);
      await load();
    } catch (e) {
      showError(e?.response?.data?.error || e?.message || "Delete failed.");
    }
  };
  const logout = async () => {
    clearNotice();
    try {
      await api.post("/auth/logout");
    } catch {}
    setUser(null);
    setMobileMenuOpen(false);
    navigate("/provider/auth", {
      replace: true,
    });
  };
  const comingSoon = (label) => {
    setMobileMenuOpen(false);
    showError(`${label} is coming soon (post-MVP).`);
  };
  const menuId = "provider-mobile-menu";
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Header with hamburger (mobile) and inline nav (md+) */}
      <header className="w-full sticky top-0 z-20 bg-gray-100 border-b border-gray-200">
        <div className="w-full px-4 sm:px-6 lg:px-10 h-14 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="flex items-center gap-2 text-gray-900 font-semibold"
          >
            <img
              src={appLogo}
              alt={t("One Community logo")}
              className="h-8 w-8 object-contain"
            />
            <span className="text-base sm:text-lg">{t("One Community")}</span>
          </Link>

          {/* Desktop nav */}
          <div className="hidden md:flex items-center gap-2">
            <span className="text-xs px-3 py-2 rounded-full bg-white border border-slate-200 text-slate-700">
              {t("Skills")}
            </span>
            <button
              type="button"
              onClick={() => comingSoon("Announcements")}
              className="text-xs px-3 py-2 rounded-full bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200"
            >
              {t("Announcements")}
            </button>
            <button
              type="button"
              onClick={() => comingSoon("Events")}
              className="text-xs px-3 py-2 rounded-full bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200"
            >
              {t("Events")}
            </button>
            <button
              type="button"
              onClick={() => comingSoon("Real Estate")}
              className="text-xs px-3 py-2 rounded-full bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200"
            >
              {t("Real Estate")}
            </button>
            <Link
              to="/provider/requests"
              className="text-xs px-3 py-2 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              {t("Requests")}
            </Link>
            <Link
              to="/provider/profile"
              className="text-xs px-3 py-2 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              {t("Profile")}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="h-10 px-3 rounded-xl bg-gradient-to-r from-blue-600 to-emerald-500 text-white font-semibold text-sm shadow-sm hover:opacity-95 active:scale-[0.99]"
            >
              {t("Logout")}
            </button>
          </div>

          {/* Mobile hamburger */}
          <button
            type="button"
            className="md:hidden h-10 w-10 rounded-xl border border-slate-200 bg-white inline-flex items-center justify-center hover:bg-slate-50 active:scale-[0.99] transition"
            aria-label={t("Open menu")}
            aria-controls={menuId}
            aria-expanded={mobileMenuOpen ? "true" : "false"}
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            <div className="flex flex-col gap-1">
              <span className="block h-0.5 w-5 bg-slate-700" />
              <span className="block h-0.5 w-5 bg-slate-700" />
              <span className="block h-0.5 w-5 bg-slate-700" />
            </div>
          </button>
        </div>

        {/* Mobile dropdown panel */}
        <div
          id={menuId}
          className={
            mobileMenuOpen
              ? "md:hidden border-t border-slate-200 bg-white"
              : "hidden"
          }
        >
          <div className="px-4 sm:px-6 lg:px-10 py-3 space-y-2">
            <div className="text-xs font-semibold text-slate-500">
              {t("Menu")}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50 text-slate-900 font-semibold text-sm text-left px-3"
            >
              {t("Skills")}
            </button>

            <button
              type="button"
              onClick={() => comingSoon("Announcements")}
              className="w-full h-11 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium text-sm text-left px-3"
            >
              {t("Announcements (soon)")}
            </button>

            <button
              type="button"
              onClick={() => comingSoon("Events")}
              className="w-full h-11 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium text-sm text-left px-3"
            >
              {t("Events (soon)")}
            </button>

            <button
              type="button"
              onClick={() => comingSoon("Real Estate")}
              className="w-full h-11 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium text-sm text-left px-3"
            >
              {t("Real Estate (soon)")}
            </button>
            <Link
              to="/provider/requests"
              onClick={() => setMobileMenuOpen(false)}
              className="block w-full h-11 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium text-sm text-left px-3 leading-[44px]"
            >
              {t("Requests")}
            </Link>
            <Link
              to="/provider/profile"
              onClick={() => setMobileMenuOpen(false)}
              className="block w-full h-11 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium text-sm text-left px-3 leading-[44px]"
            >
              {t("Profile")}
            </Link>

            <button
              type="button"
              onClick={logout}
              className="w-full h-11 rounded-xl bg-gradient-to-r from-blue-600 to-emerald-500 text-white font-semibold text-sm"
            >
              {t("Logout")}
            </button>
          </div>
        </div>
      </header>

      {/* Back-to-search OUTSIDE header */}
      <div className="w-full px-4 sm:px-6 lg:px-10 pt-3">
        <button
          type="button"
          onClick={() => navigate("/search?loc=near")}
          className="text-sm text-blue-700 hover:underline"
        >
          {t("\u2190 Go to search")}
        </button>
      </div>

      <main className="flex-1 mx-auto max-w-5xl w-full px-4 py-5">
        {notice.text ? (
          <div
            className={`mb-4 rounded-xl border px-3 py-2 text-sm ${noticeClass}`}
          >
            {t(notice.text)}
          </div>
        ) : null}

        <div className="mb-4 rounded-xl border p-3 text-sm bg-white">
          {locationReady
            ? t(
                "New skills use your saved operating location. No new GPS capture is needed.",
              )
            : t(
                "Complete location setup before creating or publishing skills.",
              )}{" "}
          <Link className="text-blue-700 underline" to="/provider/location">
            {t("Manage operating location and consent")}
          </Link>
        </div>

        <div>
          {view === "list" ? (
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <h1
                  ref={listTitleRef}
                  tabIndex={-1}
                  className="text-lg font-semibold outline-none"
                >
                  {t("My skills")}
                </h1>

                <button
                  type="button"
                  onClick={() => {
                    startCreate();
                  }}
                  className="h-10 px-3 rounded-xl bg-gradient-to-r from-blue-600 to-emerald-500 text-white font-semibold text-sm shadow-sm hover:opacity-95 active:scale-[0.99]"
                >
                  {t("New skill")}
                </button>
              </div>

              {publicLink && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                  <a href={publicLink} className="text-blue-700 underline">{t("View public listings")}</a>
                  <button type="button" className="text-blue-700 underline" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(publicLink);
                      setLinkStatus("Public link copied.");
                    } catch {
                      setLinkStatus(publicLink);
                    }
                  }}>{t("Copy public link")}</button>
                  {linkStatus && <span role="status" className="break-all">{t(linkStatus)}</span>}
                </div>
              )}
              {loading ? (
                <div className="mt-3 text-sm text-slate-600">
                  {t("Loading\u2026")}
                </div>
              ) : (
                <div
                  className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3"
                  aria-label={t("Created skills")}
                >
                  {skills.length === 0 ? (
                    <div className="text-sm text-slate-600">
                      {t("No skills yet.")}
                    </div>
                  ) : (
                    skills.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-xl border border-slate-100 p-3 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">
                            {s.title}
                          </div>
                          <div className="text-xs text-slate-600 truncate">
                            {t(s.category)} • {s.city}
                          </div>

                          {s.indexImageUrl ? (
                            <img
                              alt="index"
                              src={s.indexImageUrl}
                              className="mt-2 h-16 w-24 object-cover rounded-lg border"
                            />
                          ) : (
                            <div className="mt-2 text-xs text-slate-500">
                              {t("No image yet")}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              startEdit(s);
                            }}
                            className="h-10 px-3 rounded-xl bg-blue-50 text-blue-700 text-sm font-medium hover:bg-blue-100"
                          >
                            {t("Edit")}
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(s.id)}
                            className="h-10 px-3 rounded-xl bg-rose-600 text-white text-sm font-medium hover:bg-rose-700"
                          >
                            {t("Delete")}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-semibold">
                  {editingId ? t("Edit skill") : t("Create skill")}
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={backToSkills}
                  className="min-h-11 px-3 text-sm text-blue-700 disabled:opacity-50"
                >
                  {t("\u2039 Back to My skills")}
                </button>
              </div>

              <div className="mt-3 space-y-3">
                <input
                  ref={titleRef}
                  className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                  placeholder={t("Title")}
                  value={form.title}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      title: e.target.value,
                    }))
                  }
                />

                {/* Category dropdown + Other */}
                <div className="space-y-2">
                  <select
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-400"
                    value={categorySelect}
                    onChange={(e) => {
                      const v = e.target.value;
                      setCategorySelect(v);
                      if (v !== "__other__") setCategoryOther("");
                      setForm((p) => ({
                        ...p,
                        category: v,
                      }));
                    }}
                  >
                    <option value="" disabled>
                      {t("Select category\u2026")}
                    </option>
                    {CATEGORY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {t(o.label)}
                      </option>
                    ))}
                  </select>

                  {categorySelect === "__other__" ? (
                    <input
                      className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-400"
                      placeholder={t("Type category (e.g., electrician)")}
                      value={categoryOther}
                      onChange={(e) => setCategoryOther(e.target.value)}
                    />
                  ) : null}
                </div>

                <input
                  className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                  placeholder={t("Tags (comma separated)")}
                  value={form.tags}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      tags: e.target.value,
                    }))
                  }
                />

                <textarea
                  className="min-h-[96px] w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                  placeholder={t("Description")}
                  value={form.description}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      description: e.target.value,
                    }))
                  }
                />

                <div className="rounded-xl bg-slate-50 p-3 text-sm">
                  <strong>
                    {editingId
                      ? t("Saved listing location")
                      : t("Provider operating location")}
                  </strong>
                  <p>
                    {[form.area, form.city, form.region]
                      .filter(Boolean)
                      .join(", ") || t("Complete provider location setup.")}
                  </p>
                  {editingId && (
                    <button
                      type="button"
                      className="text-blue-700 underline p-2"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          ...profileLocation,
                          locationSource: "provider_profile",
                        }))
                      }
                    >
                      {t("Use current profile location for this listing")}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={save}
                  disabled={!locationReady || saving}
                  className="h-11 w-full rounded-xl bg-gradient-to-r from-blue-600 to-emerald-500 text-white font-semibold shadow-sm hover:opacity-95 disabled:opacity-60"
                >
                  {saving
                    ? t("Saving…")
                    : editingId
                      ? t("Save changes")
                      : t("Create skill")}
                </button>
              </div>

              {editingId ? (
                <SkillMediaUploader
                  skillId={editingId}
                  onUploaded={() => {
                    load();
                    showSuccess("✅ Images uploaded and linked to the skill.");
                  }}
                  onError={(t) => showError(t)}
                />
              ) : (
                <div className="mt-4 text-xs text-slate-500">
                  {t("Create the skill first, then upload images.")}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="w-full bg-white border-t border-slate-200">
        <div className="w-full px-4 sm:px-6 lg:px-10 py-4 text-xs text-slate-500">
          © {new Date().getFullYear()}
          {t("One Community \u2014 Provider Portal")}
        </div>
      </footer>
    </div>
  );
}
