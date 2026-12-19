(() => {
  "use strict";

  const WHATSAPP_NUMBER = "917734913712";
  const GOOGLE_SCRIPT_URL =
    "https://script.google.com/macros/s/AKfycbz0bW-aGDZ-29HlYtpzRtxisTrf2WuHoeyUH6AVI-7e2aoulMiHt4JrqRLqgwVZgMCWTQ/exec";
  const KITCHEN_LAT = 21.1965142;
  const KITCHEN_LNG = 72.855827;
  const RATE_PER_KM = 10;
  const MAX_DELIVERY_KM = 2;
  const FREE_DELIVERY_THRESHOLD = 199;
  const DELIVERY_FEE = 10;
  const FAST_DELIVERY_EXTRA = 10;
  const PACKING_CHARGE_PER_PACK = 2;
  const FALLBACK_BANNER_IMAGE =
    "https://lh3.googleusercontent.com/d/1ylhCyMaYnXC1FX_pbXP7F7SZ_3_BnNmP=w1000";
  const STORAGE_KEY = "lakhdatar_freshcut_cart_v1";
  const USER_STORAGE_KEY = "lfv_user";
  const EDITING_ORDER_KEY = "lfv_editing_order_v1";
  const LAST_ORDER_KEY = "lakhdatar_last_order_id_v1";
  const PENDING_REF_STORAGE_KEY = "lfv_pending_ref";
  const EXPRESS_DELIVERY_LABEL = "Fast Delivery within 30 Mins";
  const ORDER_STAGES = [
    "Order Placed",
    "Chopping & Packing",
    "Out for Delivery",
    "Delivered"
  ];

  function escapeXml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * Generates a crisp, self-contained SVG data URI used as the fallback
   * placeholder when a product image URL is missing or fails to load.
   */
  function makeVeggieSvg(bgStart, bgEnd, shapesMarkup, label) {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${bgStart}"/>
            <stop offset="100%" stop-color="${bgEnd}"/>
          </linearGradient>
        </defs>
        <rect width="400" height="250" fill="url(#g)"/>
        <circle cx="200" cy="128" r="88" fill="#FFFFFF" opacity="0.88"/>
        <circle cx="200" cy="128" r="76" fill="#F8FCF8" stroke="#C8E6C9" stroke-width="3"/>
        ${shapesMarkup}
        <text x="200" y="232" text-anchor="middle" font-family="Poppins, Arial, sans-serif" font-size="13" font-weight="600" fill="#2E7D32" opacity="0.85">${escapeXml(label)}</text>
      </svg>
    `.trim();
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }

  const FALLBACK_VEGGIE_IMAGE = makeVeggieSvg(
    "#E8F5E9",
    "#DCEDC8",
    `
      <path d="M168 140C164 114 186 92 214 96C220 122 198 148 168 140Z" fill="#2E7D32"/>
      <path d="M180 144C194 122 222 114 236 128C226 150 200 158 180 144Z" fill="#43A047"/>
      <circle cx="174" cy="154" r="14" fill="#EF5350"/>
      <circle cx="222" cy="152" r="15" fill="#FB8C00"/>
      <circle cx="222" cy="152" r="6" fill="#FFE0B2"/>
    `,
    "LAKHDATAR FRESHCUT VEGGIES"
  );

  // State
  let products = [];
  let isLoadingProducts = true;
  let productsLoadError = "";
  let activeCategory = "All";
  let searchQuery = "";
  let cart = loadCart(); // Array of { id, weight, qty }
  let currentUser = loadUserProfile(); // { name, mobile, address, pin, lat, lng, distanceKm } | null
  let deliveryLocation = initDeliveryLocationFromUser(); // { lat, lng, distanceKm, source }
  let editingOrder = loadEditingOrder(); // { orderId, address, mobile, previousCart } | null
  let lastOrderId = loadLastOrderId();
  let ordersRefreshInterval = null;
  let ordersViewMode = "active"; // "active" | "completed"
  let cachedMyOrders = [];
  let pendingOpenMyOrders = false;
  const locallyCancelledOrderIds = new Set();
  const cardSelections = {}; // { [productId]: { weight: string, qty: number } }
  let availableCoupons = [];
  let appliedCoupon = null; // { code, type, value, maxDiscount, minOrder, firstOrderOnly }
  let couponDraftCode = "";
  let couponErrorMsg = "";
  let isApplyingCoupon = false;
  let useRewardWallet = false;
  let selectedRewardAmount = null;

  // DOM References
  const heroBannerImg = document.getElementById("heroBannerImg");
  const productGrid = document.getElementById("productGrid");
  const productCountText = document.getElementById("productCountText");
  const emptyCatalog = document.getElementById("emptyCatalog");
  const resetFiltersBtn = document.getElementById("resetFiltersBtn");

  const searchInput = document.getElementById("searchInput");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  const categoryTabsContainer = document.getElementById("categoryTabs");
  const desktopNavCategories = document.getElementById("desktopNavCategories");
  const mobileNavCategories = document.getElementById("mobileNavCategories");

  const cartToggleBtn = document.getElementById("cartToggleBtn");
  const cartCountBadge = document.getElementById("cartCountBadge");
  const cartDrawer = document.getElementById("cartDrawer");
  const closeCartBtn = document.getElementById("closeCartBtn");
  const cartEditBanner = document.getElementById("cartEditBanner");
  const cartEditLabel = document.getElementById("cartEditLabel");
  const cancelEditOrderBtn = document.getElementById("cancelEditOrderBtn");
  const cartItemsContainer = document.getElementById("cartItemsContainer");
  const cartItemSummary = document.getElementById("cartItemSummary");
  const cartDeliveryNote = document.getElementById("cartDeliveryNote");
  const cartSubtotalEl = document.getElementById("cartSubtotal");
  const cartPackingLabelEl = document.getElementById("cartPackingLabel");
  const cartPackingFeeEl = document.getElementById("cartPackingFee");
  const cartDeliveryFeeEl = document.getElementById("cartDeliveryFee");
  const cartFastDeliveryLabelEl = document.getElementById("cartFastDeliveryLabel");
  const cartFastDeliveryFeeEl = document.getElementById("cartFastDeliveryFee");
  const cartFastDeliveryTipEl = document.getElementById("cartFastDeliveryTip");
  const cartDiscountRowEl = document.getElementById("cartDiscountRow");
  const cartDiscountLabelEl = document.getElementById("cartDiscountLabel");
  const cartDiscountAmountEl = document.getElementById("cartDiscountAmount");
  const cartRewardRowEl = document.getElementById("cartRewardRow");
  const cartRewardAmountEl = document.getElementById("cartRewardAmount");
  const cartTotalEl = document.getElementById("cartTotal");
  const openCheckoutBtn = document.getElementById("openCheckoutBtn");

  const overlay = document.getElementById("overlay");
  const checkoutModal = document.getElementById("checkoutModal");
  const closeCheckoutBtn = document.getElementById("closeCheckoutBtn");
  const checkoutExpressBanner = document.getElementById("checkoutExpressBanner");
  const checkoutOrderSummary = document.getElementById("checkoutOrderSummary");
  const checkoutCouponBox = document.getElementById("checkoutCouponBox");
  const checkoutRewardBox = document.getElementById("checkoutRewardBox");
  const checkoutForm = document.getElementById("checkoutForm");
  const whatsappSubmitBtn = document.getElementById("whatsappSubmitBtn");
  const orderSentBox = document.getElementById("orderSentBox");
  const sentOrderIdEl = document.getElementById("sentOrderId");
  const sentOrderSchedulePill = document.getElementById("sentOrderSchedulePill");
  const scheduleModeInstant = document.getElementById("scheduleModeInstant");
  const scheduleModeScheduled = document.getElementById("scheduleModeScheduled");
  const scheduleInstantCard = document.getElementById("scheduleInstantCard");
  const schedulePreorderCard = document.getElementById("schedulePreorderCard");
  const scheduleFieldsRow = document.getElementById("scheduleFieldsRow");
  const scheduleDaySelect = document.getElementById("scheduleDaySelect");
  const scheduleTimeSelect = document.getElementById("scheduleTimeSelect");
  const trackLiveOrderBtn = document.getElementById("trackLiveOrderBtn");
  const fallbackWhatsappLink = document.getElementById("fallbackWhatsappLink");
  const clearAfterOrderBtn = document.getElementById("clearAfterOrderBtn");
  const defaultWhatsappBtnHtml = whatsappSubmitBtn.innerHTML;
  let isSubmittingOrder = false;

  const guestSaveProfileGroup = document.getElementById("guestSaveProfileGroup");
  const saveProfileOnCheckout = document.getElementById("saveProfileOnCheckout");
  const checkoutPinGroup = document.getElementById("checkoutPinGroup");
  const checkoutPinInput = document.getElementById("checkoutPin");
  const checkoutPinError = document.getElementById("checkoutPinError");

  const myOrdersBtn = document.getElementById("myOrdersBtn");
  const myOrdersModal = document.getElementById("myOrdersModal");
  const closeMyOrdersBtn = document.getElementById("closeMyOrdersBtn");
  const myOrdersSubtitle = document.getElementById("myOrdersSubtitle");
  const toggleOrdersModeBtn = document.getElementById("toggleOrdersModeBtn");
  const myOrdersList = document.getElementById("myOrdersList");

  const authNavBtn = document.getElementById("authNavBtn");
  const authNavLabel = document.getElementById("authNavLabel");
  const authModal = document.getElementById("authModal");
  const closeAuthBtn = document.getElementById("closeAuthBtn");
  const authTabs = document.querySelectorAll(".auth-tab");
  const loginForm = document.getElementById("loginForm");
  const loginMobileInput = document.getElementById("loginMobile");
  const loginPinInput = document.getElementById("loginPin");
  const loginMobileError = document.getElementById("loginMobileError");
  const loginPinError = document.getElementById("loginPinError");
  const loginFormError = document.getElementById("loginFormError");
  const loginSubmitBtn = document.getElementById("loginSubmitBtn");

  const registerForm = document.getElementById("registerForm");
  const regPhotoInput = document.getElementById("regPhotoInput");
  const regPhotoPreviewImg = document.getElementById("regPhotoPreviewImg");
  const regPhotoPreviewInitials = document.getElementById("regPhotoPreviewInitials");
  const regRemovePhotoBtn = document.getElementById("regRemovePhotoBtn");
  const regPhotoError = document.getElementById("regPhotoError");
  const regNameInput = document.getElementById("regName");
  const regMobileInput = document.getElementById("regMobile");
  const regEmailInput = document.getElementById("regEmail");
  const regPinInput = document.getElementById("regPin");
  const regAddrLine1Input = document.getElementById("regAddrLine1");
  const regAddrLine2Input = document.getElementById("regAddrLine2");
  const regAddrLine3Input = document.getElementById("regAddrLine3");
  const regNameError = document.getElementById("regNameError");
  const regMobileError = document.getElementById("regMobileError");
  const regEmailError = document.getElementById("regEmailError");
  const regPinError = document.getElementById("regPinError");
  const regAddressError = document.getElementById("regAddressError");
  const regSubmitBtn = document.getElementById("regSubmitBtn");

  const profileModal = document.getElementById("profileModal");
  const closeProfileBtn = document.getElementById("closeProfileBtn");
  const profileDisplayAvatarImg = document.getElementById("profileDisplayAvatarImg");
  const profileDisplayInitials = document.getElementById("profileDisplayInitials");
  const profileDisplayName = document.getElementById("profileDisplayName");
  const profileDisplayMobile = document.getElementById("profileDisplayMobile");
  const profileMetaPills = document.getElementById("profileMetaPills");
  const profileDisplayEmail = document.getElementById("profileDisplayEmail");
  const profileDisplayGender = document.getElementById("profileDisplayGender");
  const profileDisplayAddress = document.getElementById("profileDisplayAddress");
  const profileAddressView = document.getElementById("profileAddressView");
  const toggleEditProfileBtn = document.getElementById("toggleEditProfileBtn");
  const editProfileForm = document.getElementById("editProfileForm");
  const editPhotoInput = document.getElementById("editPhotoInput");
  const editPhotoPreviewImg = document.getElementById("editPhotoPreviewImg");
  const editPhotoPreviewInitials = document.getElementById("editPhotoPreviewInitials");
  const editRemovePhotoBtn = document.getElementById("editRemovePhotoBtn");
  const editPhotoError = document.getElementById("editPhotoError");
  const editProfileName = document.getElementById("editProfileName");
  const editProfileEmail = document.getElementById("editProfileEmail");
  const editProfilePin = document.getElementById("editProfilePin");
  const editAddrLine1Input = document.getElementById("editAddrLine1");
  const editAddrLine2Input = document.getElementById("editAddrLine2");
  const editAddrLine3Input = document.getElementById("editAddrLine3");
  const editNameError = document.getElementById("editNameError");
  const editEmailError = document.getElementById("editEmailError");
  const editPinError = document.getElementById("editPinError");
  const editAddressError = document.getElementById("editAddressError");
  const saveProfileChangesBtn = document.getElementById("saveProfileChangesBtn");
  const cancelEditProfileBtn = document.getElementById("cancelEditProfileBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  let regDraftPhotoDataUrl = "";
  let editDraftPhotoDataUrl = "";
  const walletAvailableBalanceEl = document.getElementById("walletAvailableBalance");
  const walletTotalReferralsEl = document.getElementById("walletTotalReferrals");
  const walletTotalUsedEl = document.getElementById("walletTotalUsed");
  const profileReferralCodeEl = document.getElementById("profileReferralCode");
  const copyReferralCodeBtn = document.getElementById("copyReferralCodeBtn");
  const shareReferralWaLink = document.getElementById("shareReferralWaLink");

  const checkoutLocationBadge = document.getElementById("checkoutLocationBadge");
  const checkoutRadiusAlert = document.getElementById("checkoutRadiusAlert");
  const checkoutLocationError = document.getElementById("checkoutLocationError");
  const checkoutApproxDistance = document.getElementById("checkoutApproxDistance");

  const regLocationBadge = document.getElementById("regLocationBadge");
  const regRadiusAlert = document.getElementById("regRadiusAlert");
  const regLocationError = document.getElementById("regLocationError");
  const regApproxDistance = document.getElementById("regApproxDistance");

  const profileSavedLocationBadge = document.getElementById("profileSavedLocationBadge");
  const profileRadiusAlert = document.getElementById("profileRadiusAlert");
  const editLocationBadge = document.getElementById("editLocationBadge");
  const editRadiusAlert = document.getElementById("editRadiusAlert");
  const editLocationError = document.getElementById("editLocationError");
  const editApproxDistance = document.getElementById("editApproxDistance");

  const shopDeliveryMapEl = document.getElementById("shopDeliveryMap");
  const checkMapLocationBtn = document.getElementById("checkMapLocationBtn");
  const mapLocationBadge = document.getElementById("mapLocationBadge");
  const mapLocationError = document.getElementById("mapLocationError");
  const openKitchenGoogleMapsBtn = document.getElementById("openKitchenGoogleMapsBtn");
  let shopMap = null;
  let shopRadiusCircle = null;
  let customerMapMarker = null;

  const customerNameInput = document.getElementById("customerName");
  const customerMobileInput = document.getElementById("customerMobile");
  const deliveryAddressInput = document.getElementById("deliveryAddress");
  const nameError = document.getElementById("nameError");
  const mobileError = document.getElementById("mobileError");
  const addressError = document.getElementById("addressError");

  const toastEl = document.getElementById("toast");
  let toastTimer = null;

  // Storage Helpers
  function loadCart() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          typeof item.weight === "string" &&
          Number.isInteger(item.qty) &&
          item.qty > 0
      );
    } catch {
      return [];
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }

  function loadLastOrderId() {
    try {
      return localStorage.getItem(LAST_ORDER_KEY) || "";
    } catch {
      return "";
    }
  }

  function saveLastOrderId(orderId) {
    lastOrderId = orderId;
    try {
      localStorage.setItem(LAST_ORDER_KEY, orderId);
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadUserProfile() {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        typeof parsed !== "object" ||
        !parsed.name ||
        !parsed.mobile ||
        !parsed.address
      ) {
        return null;
      }
      return {
        name: String(parsed.name).trim(),
        mobile: String(parsed.mobile).trim(),
        address: String(parsed.address).trim(),
        email: String(parsed.email ?? "").trim(),
        gender: String(parsed.gender ?? "").trim(),
        photo: String(parsed.photo ?? "").trim(),
        pin: String(parsed.pin ?? "").trim(),
        lat: Number.isFinite(Number(parsed.lat)) ? Number(parsed.lat) : null,
        lng: Number.isFinite(Number(parsed.lng)) ? Number(parsed.lng) : null,
        distanceKm:
          Number.isFinite(Number(parsed.distanceKm)) && Number(parsed.distanceKm) > 0
            ? Number(parsed.distanceKm)
            : null,
        referralCode: String(parsed.referralCode ?? "").trim().toUpperCase(),
        referredBy: String(parsed.referredBy ?? "").trim().toUpperCase(),
        rewardBalance: Math.max(0, Math.round(Number(parsed.rewardBalance) || 0)),
        totalReferrals: Math.max(0, Math.round(Number(parsed.totalReferrals) || 0)),
        totalRewardUsed: Math.max(0, Math.round(Number(parsed.totalRewardUsed) || 0))
      };
    } catch {
      return null;
    }
  }

  function initDeliveryLocationFromUser() {
    if (currentUser && currentUser.lat !== null && currentUser.lng !== null) {
      const dist =
        currentUser.distanceKm !== null
          ? currentUser.distanceKm
          : Math.max(
              0.1,
              Math.round(
                haversineDistanceKm(KITCHEN_LAT, KITCHEN_LNG, currentUser.lat, currentUser.lng) *
                  1.25 *
                  10
              ) / 10
            );
      return {
        lat: currentUser.lat,
        lng: currentUser.lng,
        distanceKm: dist,
        source: "gps"
      };
    }
    if (currentUser && currentUser.distanceKm !== null) {
      return {
        lat: null,
        lng: null,
        distanceKm: currentUser.distanceKm,
        source: "manual"
      };
    }
    return { lat: null, lng: null, distanceKm: null, source: "" };
  }

  function saveUserProfileLocal(user) {
    const existing =
      currentUser &&
      normalizeIndianMobile(currentUser.mobile) === normalizeIndianMobile(user.mobile)
        ? currentUser
        : null;
    currentUser = {
      name: String(user.name).trim(),
      mobile: String(user.mobile).trim(),
      address: String(user.address).trim(),
      email:
        user.email !== undefined
          ? String(user.email ?? "").trim()
          : String(existing?.email ?? "").trim(),
      gender:
        user.gender !== undefined
          ? String(user.gender ?? "").trim()
          : String(existing?.gender ?? "").trim(),
      photo:
        user.photo !== undefined
          ? String(user.photo ?? "").trim()
          : String(existing?.photo ?? "").trim(),
      pin:
        user.pin !== undefined && String(user.pin).trim() !== ""
          ? String(user.pin).trim()
          : String(existing?.pin ?? "").trim(),
      lat: user.lat !== undefined && user.lat !== null && Number.isFinite(Number(user.lat)) ? Number(user.lat) : null,
      lng: user.lng !== undefined && user.lng !== null && Number.isFinite(Number(user.lng)) ? Number(user.lng) : null,
      distanceKm:
        user.distanceKm !== undefined &&
        user.distanceKm !== null &&
        Number.isFinite(Number(user.distanceKm)) &&
        Number(user.distanceKm) > 0
          ? Number(user.distanceKm)
          : null,
      referralCode: String(
        user.referralCode ??
          (currentUser && normalizeIndianMobile(currentUser.mobile) === normalizeIndianMobile(user.mobile)
            ? currentUser.referralCode
            : "") ??
          ""
      )
        .trim()
        .toUpperCase(),
      referredBy: String(
        user.referredBy ??
          (currentUser && normalizeIndianMobile(currentUser.mobile) === normalizeIndianMobile(user.mobile)
            ? currentUser.referredBy
            : "") ??
          ""
      )
        .trim()
        .toUpperCase(),
      rewardBalance: Math.max(
        0,
        Math.round(
          Number(
            user.rewardBalance !== undefined
              ? user.rewardBalance
              : currentUser && normalizeIndianMobile(currentUser.mobile) === normalizeIndianMobile(user.mobile)
                ? currentUser.rewardBalance
                : 0
          ) || 0
        )
      ),
      totalReferrals: Math.max(
        0,
        Math.round(
          Number(
            user.totalReferrals !== undefined
              ? user.totalReferrals
              : currentUser && normalizeIndianMobile(currentUser.mobile) === normalizeIndianMobile(user.mobile)
                ? currentUser.totalReferrals
                : 0
          ) || 0
        )
      ),
      totalRewardUsed: Math.max(
        0,
        Math.round(
          Number(
            user.totalRewardUsed !== undefined
              ? user.totalRewardUsed
              : currentUser && normalizeIndianMobile(currentUser.mobile) === normalizeIndianMobile(user.mobile)
                ? currentUser.totalRewardUsed
                : 0
          ) || 0
        )
      )
    };
    try {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(currentUser));
    } catch {
      // Ignore storage quota errors
    }
    syncAuthNavUI();
  }

  function clearUserProfileLocal() {
    currentUser = null;
    useRewardWallet = false;
    selectedRewardAmount = null;
    deliveryLocation = { lat: null, lng: null, distanceKm: null, source: "" };
    try {
      localStorage.removeItem(USER_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    syncAuthNavUI();
    syncAllLocationUIs();
    syncAllRewardWalletUIs();
    renderCart();
  }

  async function refreshCurrentUserProfile() {
    if (!currentUser || !currentUser.mobile) return null;
    try {
      const url = `${GOOGLE_SCRIPT_URL}?action=getProfile&mobile=${encodeURIComponent(currentUser.mobile)}`;
      const response = await fetch(url, { method: "GET" });
      if (!response.ok) return null;
      const data = await response.json();
      const profileData = data?.profile || data?.user || data;
      if (!data || data.success === false || !profileData) return null;

      const parsedLat = Number(profileData?.lat ?? profileData?.Lat);
      const parsedLng = Number(profileData?.lng ?? profileData?.Lng);
      const incomingEmail = profileData?.email ?? profileData?.Email;
      const incomingGender = profileData?.gender ?? profileData?.Gender;
      const incomingPhoto = profileData?.photo ?? profileData?.Photo;
      const mergedProfile = {
        ...currentUser,
        name:
          String(profileData?.name ?? profileData?.Name ?? currentUser.name).trim() ||
          currentUser.name,
        mobile:
          String(profileData?.mobile ?? profileData?.Mobile ?? currentUser.mobile).trim() ||
          currentUser.mobile,
        address:
          String(profileData?.address ?? profileData?.Address ?? currentUser.address).trim() ||
          currentUser.address,
        email:
          incomingEmail !== undefined
            ? String(incomingEmail ?? "").trim()
            : String(currentUser.email ?? "").trim(),
        gender:
          incomingGender !== undefined
            ? String(incomingGender ?? "").trim()
            : String(currentUser.gender ?? "").trim(),
        photo:
          incomingPhoto !== undefined
            ? String(incomingPhoto ?? "").trim()
            : String(currentUser.photo ?? "").trim(),
        lat: Number.isFinite(parsedLat) && parsedLat !== 0 ? parsedLat : currentUser.lat,
        lng: Number.isFinite(parsedLng) && parsedLng !== 0 ? parsedLng : currentUser.lng,
        referralCode: String(
          profileData?.referralCode ?? profileData?.ReferralCode ?? currentUser.referralCode ?? ""
        )
          .trim()
          .toUpperCase(),
        referredBy: String(
          profileData?.referredBy ?? profileData?.ReferredBy ?? currentUser.referredBy ?? ""
        )
          .trim()
          .toUpperCase(),
        rewardBalance: Math.max(
          0,
          Math.round(
            Number(
              profileData?.rewardBalance ??
                profileData?.RewardBalance ??
                currentUser.rewardBalance ??
                0
            ) || 0
          )
        ),
        totalReferrals: Math.max(
          0,
          Math.round(
            Number(
              profileData?.totalReferrals ??
                profileData?.TotalReferrals ??
                currentUser.totalReferrals ??
                0
            ) || 0
          )
        ),
        totalRewardUsed: Math.max(
          0,
          Math.round(
            Number(
              profileData?.totalRewardUsed ??
                profileData?.TotalRewardUsed ??
                currentUser.totalRewardUsed ??
                0
            ) || 0
          )
        )
      };

      saveUserProfileLocal(mergedProfile);
      if (profileModal && !profileModal.hidden) {
        renderProfileInfo();
      }
      renderCart();
      if (checkoutModal && !checkoutModal.hidden) {
        renderCheckoutSummary();
      }
      return mergedProfile;
    } catch {
      return null;
    }
  }

  function loadEditingOrder() {
    try {
      const raw = localStorage.getItem(EDITING_ORDER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !parsed.orderId) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function saveEditingOrder(data) {
    editingOrder = data;
    try {
      if (data) {
        localStorage.setItem(EDITING_ORDER_KEY, JSON.stringify(data));
      } else {
        localStorage.removeItem(EDITING_ORDER_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function syncAuthNavUI() {
    if (currentUser && currentUser.name) {
      const firstName = currentUser.name.trim().split(/\s+/)[0] || "Customer";
      authNavLabel.textContent = `Hi, ${firstName}`;
      authNavBtn.classList.add("logged-in");
    } else {
      authNavLabel.textContent = "Login / Profile";
      authNavBtn.classList.remove("logged-in");
    }
  }

  async function syncProfileToSheet(profile) {
    await fetch(GOOGLE_SCRIPT_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        action: "saveProfile",
        name: profile.name,
        mobile: profile.mobile,
        pin: profile.pin ?? "",
        address: profile.address,
        email: profile.email ?? "",
        gender: profile.gender ?? "",
        photo: profile.photo ?? "",
        lat: profile.lat ?? "",
        lng: profile.lng ?? ""
      })
    });
  }

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineDistanceKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  async function calculateRoadDistanceKm(custLat, custLng) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${KITCHEN_LNG},${KITCHEN_LAT};${custLng},${custLat}?overview=false`;
      const response = await fetch(osrmUrl, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`OSRM HTTP ${response.status}`);
      }
      const data = await response.json();
      const meters = data?.routes?.[0]?.distance;
      if (!Number.isFinite(meters) || meters < 0) {
        throw new Error("Invalid OSRM distance");
      }
      const km = Math.round((meters / 1000) * 10) / 10;
      return meters > 0 ? Math.max(0.1, km) : 0.1;
    } catch {
      const straightKm = haversineDistanceKm(KITCHEN_LAT, KITCHEN_LNG, custLat, custLng);
      const roadFallbackKm = Math.round(straightKm * 1.25 * 10) / 10;
      return Math.max(0.1, roadFallbackKm);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function isDistanceOutOfRadius(loc) {
    return Boolean(loc && Number.isFinite(loc.distanceKm) && loc.distanceKm > MAX_DELIVERY_KM);
  }

  function getLocationBadgeText(loc) {
    if (!loc || !Number.isFinite(loc.distanceKm) || loc.distanceKm <= 0) return "";
    if (loc.distanceKm > MAX_DELIVERY_KM) return "";
    return `Delivery Available • ${loc.distanceKm.toFixed(1)} km from kitchen`;
  }

  function getRadiusWarningText(loc) {
    if (!isDistanceOutOfRadius(loc)) return "";
    return `Sorry! Your location is ${loc.distanceKm.toFixed(1)} km away. Currently, we only deliver within ${MAX_DELIVERY_KM} km of Sargam Park Society, Near Sarita Society, Surat.`;
  }

  function buildBulkInquiryWhatsAppUrl(distanceKm) {
    const distLabel = Number.isFinite(distanceKm) ? `${distanceKm.toFixed(1)} km` : `beyond ${MAX_DELIVERY_KM} km`;
    const cartLines = cart.length
      ? cart
          .map((item) => {
            const product = getProductById(item.id);
            return product ? `- ${product.name} (${item.weight}) x ${item.qty}` : "";
          })
          .filter(Boolean)
          .join("\n")
      : "- Custom bulk / event order inquiry";
    const { subtotal } = getCartTotals();
    const lines = [
      "Hello *Lakhdatar Freshcut Veggies*!",
      `My location is *${distLabel}* away (outside Delivery within ${MAX_DELIVERY_KM} km of Sargam Park Society, Near Sarita Society, Surat).`,
      "I would like to ask about *bulk / event delivery*.",
      "",
      "*Cart / Items:*",
      cartLines
    ];
    if (subtotal > 0) {
      lines.push(`*Item Subtotal:* ₹${subtotal}`);
    }
    if (deliveryLocation.lat !== null && deliveryLocation.lng !== null) {
      lines.push(`*Map Pin:* https://maps.google.com/?q=${deliveryLocation.lat},${deliveryLocation.lng}`);
    }
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(lines.join("\n"))}`;
  }

  function applyLocationToElements(badgeEl, alertEl, selectEl, loc, approxVal) {
    const badgeText = getLocationBadgeText(loc);
    const warningText = getRadiusWarningText(loc);

    if (badgeEl) {
      if (badgeText) {
        badgeEl.textContent = badgeText;
        badgeEl.hidden = false;
      } else {
        badgeEl.hidden = true;
      }
    }

    if (alertEl) {
      if (warningText) {
        const msgEl = alertEl.querySelector(".delivery-radius-alert-msg");
        const linkEl = alertEl.querySelector(".delivery-bulk-link");
        if (msgEl) msgEl.textContent = warningText;
        if (linkEl) linkEl.href = buildBulkInquiryWhatsAppUrl(loc.distanceKm);
        alertEl.hidden = false;
      } else {
        alertEl.hidden = true;
      }
    }

    if (selectEl) {
      selectEl.value = approxVal;
    }
  }

  function syncCheckoutSubmitAvailability() {
    if (!whatsappSubmitBtn || isSubmittingOrder) return;
    whatsappSubmitBtn.disabled = isDistanceOutOfRadius(deliveryLocation);
  }

  function syncAllLocationUIs() {
    const approxVal =
      deliveryLocation.source === "manual" && deliveryLocation.distanceKm
        ? String(
            deliveryLocation.distanceKm > MAX_DELIVERY_KM
              ? 3
              : Math.min(
                  MAX_DELIVERY_KM,
                  Math.max(0.5, Math.round(deliveryLocation.distanceKm * 2) / 2)
                )
          )
        : "";

    [
      [checkoutLocationBadge, checkoutRadiusAlert, checkoutApproxDistance],
      [regLocationBadge, regRadiusAlert, regApproxDistance],
      [editLocationBadge, editRadiusAlert, editApproxDistance]
    ].forEach(([badgeEl, alertEl, selectEl]) => {
      applyLocationToElements(badgeEl, alertEl, selectEl, deliveryLocation, approxVal);
    });

    const profileLoc = currentUser
      ? {
          lat: currentUser.lat,
          lng: currentUser.lng,
          distanceKm: currentUser.distanceKm
        }
      : null;
    applyLocationToElements(profileSavedLocationBadge, profileRadiusAlert, null, profileLoc, "");

    syncCheckoutSubmitAvailability();
  }

  async function ensureUserLocationDistance() {
    if (!currentUser) return;
    if (currentUser.lat !== null && currentUser.lng !== null) {
      const dist = await calculateRoadDistanceKm(currentUser.lat, currentUser.lng);
      deliveryLocation = {
        lat: currentUser.lat,
        lng: currentUser.lng,
        distanceKm: dist,
        source: "gps"
      };
      if (currentUser.distanceKm !== dist) {
        saveUserProfileLocal({ ...currentUser, distanceKm: dist });
      }
      syncAllLocationUIs();
      renderCart();
      if (!checkoutModal.hidden) {
        renderCheckoutSummary();
      }
    } else if (currentUser.distanceKm !== null) {
      deliveryLocation = {
        lat: null,
        lng: null,
        distanceKm: currentUser.distanceKm,
        source: "manual"
      };
      syncAllLocationUIs();
      renderCart();
      if (!checkoutModal.hidden) {
        renderCheckoutSummary();
      }
    }
  }

  function parseGramsFromUnit(unitStr) {
    const match = String(unitStr || "").match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|gms|gram|grams)?/i);
    if (!match) return 1000;
    const val = Number(match[1]);
    if (!Number.isFinite(val) || val <= 0) return 1000;
    const unitPart = (match[2] || "").toLowerCase();
    return unitPart === "kg" ? Math.round(val * 1000) : Math.round(val);
  }

  function formatWeightLabel(grams) {
    return grams === 1000 ? "1kg" : `${grams}g`;
  }

  function getCardUnitPrice(product, selection) {
    if (product.isWeight) {
      return Math.round(product.pricePerGram * selection.grams);
    }
    return Math.round(product.basePrice);
  }

  function getCardTotalPrice(product, selection) {
    if (product.isWeight) {
      return Math.round(product.pricePerGram * selection.grams * selection.qty);
    }
    return Math.round(product.basePrice * selection.qty);
  }

  function getCartItemUnitPrice(item, product) {
    if (product) {
      if (product.isWeight) {
        const grams =
          Number.isFinite(item.grams) && item.grams >= 100
            ? item.grams
            : parseGramsFromUnit(item.weight);
        return Math.round(product.pricePerGram * grams);
      }
      return Math.round(product.basePrice);
    }
    return Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : 0;
  }

  function reconcileCartWithProducts() {
    let changed = false;
    const validCart = [];

    cart.forEach((item) => {
      const product = getProductById(item.id);
      if (!product || !product.inStock) {
        changed = true;
        return;
      }
      const nextPackingPerPack = Number(product.packingPerPack) || 0;
      const currentPackingPerPack = Number(item.packingPerPack);
      if (!Number.isFinite(currentPackingPerPack) || currentPackingPerPack !== nextPackingPerPack) {
        changed = true;
      }

      if (product.isWeight) {
        const grams =
          Number.isFinite(item.grams) && item.grams >= 100
            ? item.grams
            : parseGramsFromUnit(item.weight);
        if (grams < 100) {
          changed = true;
          return;
        }
        const unitPrice = Math.round(product.pricePerGram * grams);
        if (item.unitPrice !== unitPrice) {
          changed = true;
        }
        validCart.push({
          ...item,
          grams,
          unitPrice,
          packingPerPack: nextPackingPerPack
        });
      } else {
        if (item.weight !== product.unit) {
          changed = true;
          return;
        }
        const unitPrice = Math.round(product.basePrice);
        if (item.unitPrice !== unitPrice) {
          changed = true;
        }
        validCart.push({
          ...item,
          unitPrice,
          packingPerPack: nextPackingPerPack
        });
      }
    });

    if (changed || validCart.length !== cart.length) {
      cart = validCart;
      saveCart();
    } else {
      cart = validCart;
    }
    checkCouponMinOrderAfterCartChange();
  }

  function getProductById(id) {
    return products.find((p) => p.id === id);
  }

  function formatINR(amount) {
    return `₹${Number(amount).toLocaleString("en-IN")}`;
  }

  function getCartQtyForVariant(productId, weight) {
    const match = cart.find((item) => item.id === productId && item.weight === weight);
    return match ? match.qty : 0;
  }

  function getCartTotals() {
    const totalPacks = cart.reduce((sum, item) => sum + item.qty, 0);
    const subtotal = cart.reduce((sum, item) => {
      const product = getProductById(item.id);
      const unitPrice = getCartItemUnitPrice(item, product);
      return sum + unitPrice * item.qty;
    }, 0);
    const packedItemCount = cart.reduce(
      (sum, item) => sum + ((Number(item.packingPerPack) > 0) ? item.qty : 0),
      0
    );
    const totalPackingCharge = Math.round(
      cart.reduce((sum, item) => sum + ((Number(item.packingPerPack) || 0) * item.qty), 0)
    );
    const distanceKm =
      Number.isFinite(deliveryLocation.distanceKm) && deliveryLocation.distanceKm > 0
        ? deliveryLocation.distanceKm
        : null;
    const distanceCharge =
      subtotal === 0
        ? 0
        : distanceKm !== null
          ? Math.max(10, Math.round(distanceKm * RATE_PER_KM))
          : DELIVERY_FEE;

    let discountAmount = 0;
    let freeDeliveryByCoupon = false;
    if (subtotal > 0 && appliedCoupon) {
      const couponType = String(appliedCoupon.type || "").trim().toLowerCase();
      const couponValue = Number(appliedCoupon.value) || 0;
      const couponMaxDiscount = Number(appliedCoupon.maxDiscount) || 0;

      if (couponType === "percent") {
        discountAmount = Math.round((subtotal * couponValue) / 100);
        if (couponMaxDiscount > 0) {
          discountAmount = Math.min(discountAmount, couponMaxDiscount);
        }
        discountAmount = Math.min(subtotal, Math.max(0, discountAmount));
      } else if (couponType === "flat") {
        discountAmount = Math.min(subtotal, Math.max(0, Math.round(couponValue)));
      } else if (couponType === "freedelivery") {
        discountAmount = 0;
        freeDeliveryByCoupon = true;
      }
    }

    const deliveryMode = getDeliveryMode();
    const fastDeliveryFee =
      subtotal > 0 && deliveryMode === "fast" ? FAST_DELIVERY_EXTRA : 0;

    const deliveryFee =
      subtotal === 0
        ? 0
        : freeDeliveryByCoupon || subtotal >= FREE_DELIVERY_THRESHOLD
          ? 0
          : distanceCharge;
    const payableBeforeReward = Math.max(
      0,
      subtotal + totalPackingCharge + deliveryFee + fastDeliveryFee - discountAmount
    );
    const rewardBalance = currentUser
      ? Math.max(0, Math.round(Number(currentUser.rewardBalance) || 0))
      : 0;
    const maxUsableReward =
      currentUser && rewardBalance > 0 && subtotal > 0
        ? Math.min(rewardBalance, payableBeforeReward)
        : 0;

    let rewardUsed = 0;
    if (useRewardWallet && maxUsableReward > 0) {
      const requestedReward =
        selectedRewardAmount === null || Number.isNaN(Number(selectedRewardAmount))
          ? maxUsableReward
          : Math.round(Number(selectedRewardAmount));
      rewardUsed = Math.min(rewardBalance, Math.max(0, requestedReward), payableBeforeReward);
    }
    const total = Math.max(0, payableBeforeReward - rewardUsed);
    return {
      totalItems: totalPacks,
      totalPacks,
      packedItemCount,
      packedItemsCount: packedItemCount,
      subtotal,
      packingCharge: totalPackingCharge,
      totalPackingCharge,
      distanceKm,
      distanceCharge,
      deliveryFee,
      deliveryMode,
      fastDeliveryFee,
      freeDeliveryByCoupon,
      discountAmount,
      appliedCouponCode: appliedCoupon ? appliedCoupon.code : "",
      payableBeforeReward,
      rewardBalance,
      maxUsableReward,
      rewardUsed,
      total
    };
  }

  function formatCouponPillLabel(coupon) {
    const code = String(coupon.code || "").trim().toUpperCase();
    const typeLower = String(coupon.type || "").trim().toLowerCase();
    const value = Number(coupon.value) || 0;
    if (typeLower === "percent") {
      return `${code} • ${value}% OFF${coupon.firstOrderOnly ? " (1st Order)" : ""}`;
    }
    if (typeLower === "flat") {
      return `${code} • ₹${value} OFF`;
    }
    if (typeLower === "freedelivery") {
      return `${code} • Free Delivery`;
    }
    return code;
  }

  function getPendingReferralCode() {
    try {
      return String(localStorage.getItem(PENDING_REF_STORAGE_KEY) || "")
        .trim()
        .toUpperCase();
    } catch {
      return "";
    }
  }

  function setPendingReferralCode(rawCode) {
    const code = String(rawCode || "")
      .trim()
      .toUpperCase();
    try {
      if (code) {
        localStorage.setItem(PENDING_REF_STORAGE_KEY, code);
      } else {
        localStorage.removeItem(PENDING_REF_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }

  function clearPendingReferralCode() {
    try {
      localStorage.removeItem(PENDING_REF_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  function captureReferralCodeFromUrl() {
    try {
      const refParam = new URLSearchParams(window.location.search).get("ref");
      const cleanRef = String(refParam || "")
        .trim()
        .toUpperCase();
      if (cleanRef) {
        setPendingReferralCode(cleanRef);
      }
    } catch {
      // Ignore malformed URL search params
    }
  }

  function applyPendingReferralPreFill() {
    const pendingRef = getPendingReferralCode();
    if (!pendingRef || appliedCoupon) return;
    const ownRefCode = String(currentUser?.referralCode || "")
      .trim()
      .toUpperCase();
    if (ownRefCode && pendingRef === ownRefCode) {
      if (couponDraftCode === ownRefCode) {
        couponDraftCode = "";
      }
      return;
    }
    if (!couponDraftCode) {
      couponDraftCode = pendingRef;
    }
  }

  function syncAllCouponUIs() {
    const pendingRef = getPendingReferralCode();
    const ownRefCode = String(currentUser?.referralCode || "")
      .trim()
      .toUpperCase();
    const showRefHint = Boolean(
      pendingRef &&
        !appliedCoupon &&
        (!ownRefCode || pendingRef !== ownRefCode) &&
        couponDraftCode === pendingRef
    );

    document.querySelectorAll("[data-coupon-box]").forEach((boxEl) => {
      const offersWrap = boxEl.querySelector("[data-coupon-offers]");
      const inputEl = boxEl.querySelector("[data-coupon-input]");
      const applyBtn = boxEl.querySelector('[data-action="apply-coupon"]');
      const removeBtn = boxEl.querySelector('[data-action="remove-coupon"]');
      const refHintEl = boxEl.querySelector("[data-coupon-ref-hint]");
      const badgeEl = boxEl.querySelector("[data-coupon-badge]");
      const errEl = boxEl.querySelector("[data-coupon-error]");

      if (offersWrap) {
        if (availableCoupons.length > 0) {
          offersWrap.innerHTML = availableCoupons
            .map((coupon) => {
              const code = String(coupon.code || "").trim().toUpperCase();
              const isApplied = appliedCoupon && appliedCoupon.code === code;
              return `<button type="button" class="coupon-offer-pill${isApplied ? " active" : ""}" data-action="select-coupon-pill" data-code="${escapeHtml(code)}">${escapeHtml(formatCouponPillLabel(coupon))}</button>`;
            })
            .join("");
          offersWrap.hidden = false;
        } else {
          offersWrap.innerHTML = "";
          offersWrap.hidden = true;
        }
      }

      if (inputEl && document.activeElement !== inputEl) {
        inputEl.value = appliedCoupon ? appliedCoupon.code : couponDraftCode;
      }

      if (inputEl) {
        inputEl.disabled = Boolean(appliedCoupon) || isApplyingCoupon;
      }

      if (applyBtn) {
        const hideApply = Boolean(appliedCoupon);
        applyBtn.hidden = hideApply;
        applyBtn.style.display = hideApply ? "none" : "";
        applyBtn.disabled = isApplyingCoupon || cart.length === 0;
        applyBtn.textContent = isApplyingCoupon ? "Applying..." : "Apply";
      }

      if (removeBtn) {
        const showRemove = Boolean(appliedCoupon);
        removeBtn.hidden = !showRemove;
        removeBtn.style.display = showRemove ? "" : "none";
        removeBtn.disabled = isApplyingCoupon;
      }

      if (refHintEl) {
        if (showRefHint) {
          refHintEl.textContent =
            "Friend's referral code detected — enter your mobile number & tap Apply for ₹10 OFF on your 1st order.";
          refHintEl.hidden = false;
        } else {
          refHintEl.textContent = "";
          refHintEl.hidden = true;
        }
      }

      if (badgeEl) {
        if (appliedCoupon) {
          badgeEl.textContent = `Coupon ${appliedCoupon.code} Applied!`;
          badgeEl.hidden = false;
        } else {
          badgeEl.hidden = true;
        }
      }

      if (errEl) {
        if (couponErrorMsg) {
          errEl.textContent = couponErrorMsg;
          errEl.hidden = false;
        } else {
          errEl.textContent = "";
          errEl.hidden = true;
        }
      }
    });
  }

  function checkCouponMinOrderAfterCartChange() {
    if (!appliedCoupon) return;
    const subtotal = cart.reduce((sum, item) => {
      const product = getProductById(item.id);
      const unitPrice = getCartItemUnitPrice(item, product);
      return sum + unitPrice * item.qty;
    }, 0);

    if (cart.length === 0 || subtotal === 0) {
      appliedCoupon = null;
      couponDraftCode = "";
      couponErrorMsg = "";
      syncAllCouponUIs();
      return;
    }

    const minOrder = Number(appliedCoupon.minOrder) || 0;
    if (minOrder > 0 && subtotal < minOrder) {
      const removedCode = appliedCoupon.code;
      appliedCoupon = null;
      couponErrorMsg = `Coupon ${removedCode} removed: minimum order of ${formatINR(minOrder)} is required.`;
      syncAllCouponUIs();
      showToast(couponErrorMsg);
    }
  }

  async function fetchCoupons() {
    try {
      const response = await fetch(`${GOOGLE_SCRIPT_URL}?action=coupons`, { method: "GET" });
      if (!response.ok) return;
      const data = await response.json();
      const rawList = Array.isArray(data?.coupons) ? data.coupons : Array.isArray(data) ? data : [];
      availableCoupons = rawList
        .map((c) => {
          if (!c || typeof c !== "object") return null;
          const code = String(c.code || "").trim().toUpperCase();
          if (!code || code === "REF-REWARD10") return null;
          return {
            code,
            type: String(c.type || "").trim(),
            value: Number(c.value) || 0,
            maxDiscount: Number(c.maxDiscount) || 0,
            minOrder: Number(c.minOrder) || 0,
            firstOrderOnly: Boolean(c.firstOrderOnly)
          };
        })
        .filter(Boolean);
      syncAllCouponUIs();
    } catch {
      // Fail gracefully if offline
    }
  }

  async function applyCouponCode(rawCode) {
    const code = String(rawCode || "").trim().toUpperCase();
    couponDraftCode = code;
    if (!code) {
      couponErrorMsg = "Please enter a coupon code.";
      syncAllCouponUIs();
      return;
    }
    if (cart.length === 0) {
      couponErrorMsg = "Add items to cart before applying a coupon.";
      syncAllCouponUIs();
      return;
    }

    const formMobile = normalizeIndianMobile(customerMobileInput?.value?.trim() || "");
    const userMobile = normalizeIndianMobile(currentUser?.mobile || "");
    const mobile = /^[6-9]\d{9}$/.test(formMobile)
      ? formMobile
      : /^[6-9]\d{9}$/.test(userMobile)
        ? userMobile
        : "";
    const { subtotal } = getCartTotals();

    isApplyingCoupon = true;
    couponErrorMsg = "";
    syncAllCouponUIs();

    try {
      const url = `${GOOGLE_SCRIPT_URL}?action=applyCoupon&code=${encodeURIComponent(code)}&mobile=${encodeURIComponent(mobile)}&subtotal=${encodeURIComponent(subtotal)}`;
      const response = await fetch(url, { method: "GET" });
      const data = await response.json();

      if (!response.ok || !data || data.valid !== true || !data.coupon) {
        appliedCoupon = null;
        couponErrorMsg = data?.message || "Invalid or inapplicable coupon code.";
      } else {
        appliedCoupon = {
          code: String(data.coupon.code || code).trim().toUpperCase(),
          type: String(data.coupon.type || "").trim(),
          value: Number(data.coupon.value) || 0,
          maxDiscount: Number(data.coupon.maxDiscount) || 0,
          minOrder: Number(data.coupon.minOrder) || 0,
          firstOrderOnly: Boolean(data.coupon.firstOrderOnly)
        };
        couponDraftCode = appliedCoupon.code;
        couponErrorMsg = "";
        showToast(`Coupon ${appliedCoupon.code} Applied!`);
      }
    } catch {
      appliedCoupon = null;
      couponErrorMsg = "Could not verify coupon right now. Please try again.";
    } finally {
      isApplyingCoupon = false;
      syncAllCouponUIs();
      renderCart();
      if (!checkoutModal.hidden) {
        renderCheckoutSummary();
      }
    }
  }

  function removeAppliedCoupon() {
    appliedCoupon = null;
    couponDraftCode = "";
    couponErrorMsg = "";
    syncAllCouponUIs();
    renderCart();
    if (!checkoutModal.hidden) {
      renderCheckoutSummary();
    }
    showToast("Coupon removed");
  }

  function syncAllRewardWalletUIs() {
    const boxes = document.querySelectorAll("[data-reward-box]");
    if (!boxes.length) return;

    const { rewardBalance, maxUsableReward, rewardUsed } = getCartTotals();
    const shouldShow = Boolean(currentUser && rewardBalance > 0 && cart.length > 0);
    const activeInputEl = document.activeElement?.matches?.("[data-reward-amount-input]")
      ? document.activeElement
      : null;

    boxes.forEach((box) => {
      if (!shouldShow) {
        box.hidden = true;
        box.innerHTML = "";
        box.dataset.stateKey = "";
        return;
      }

      box.hidden = false;
      const stateKey = `${rewardBalance}|${useRewardWallet ? 1 : 0}|${maxUsableReward}`;
      const remainingAfterOrder = Math.max(0, rewardBalance - rewardUsed);
      const statusHtml = useRewardWallet
        ? `Using <strong>${formatINR(rewardUsed)}</strong> &bull; Remaining Wallet Balance after order: <strong>${formatINR(remainingAfterOrder)}</strong>`
        : `Save up to <strong>${formatINR(maxUsableReward)}</strong> on this order`;

      if (box.dataset.stateKey === stateKey && box.querySelector("[data-reward-toggle]")) {
        const statusEl = box.querySelector(".reward-wallet-status");
        if (statusEl) statusEl.innerHTML = statusHtml;
        const amtInput = box.querySelector("[data-reward-amount-input]");
        if (amtInput && amtInput !== activeInputEl) {
          amtInput.max = String(maxUsableReward);
          amtInput.value = String(rewardUsed > 0 ? rewardUsed : maxUsableReward);
        }
        return;
      }

      box.dataset.stateKey = stateKey;
      const displayAmount =
        selectedRewardAmount === null
          ? maxUsableReward
          : Math.min(maxUsableReward, Math.max(0, Math.round(selectedRewardAmount)));

      box.innerHTML = `
        <div class="reward-wallet-header">
          <span class="reward-wallet-title">Referral Reward Wallet</span>
          <span class="reward-wallet-balance">Available Reward Balance: ${formatINR(rewardBalance)}</span>
        </div>
        <label class="reward-wallet-toggle">
          <input type="checkbox" data-reward-toggle ${useRewardWallet ? "checked" : ""} ${maxUsableReward <= 0 ? "disabled" : ""} />
          <span>Use Reward Balance on this order</span>
        </label>
        ${
          useRewardWallet && maxUsableReward > 0
            ? `
          <div class="reward-wallet-input-row">
            <label>Amount to use (&#8377;)</label>
            <input
              type="number"
              class="reward-amount-input"
              data-reward-amount-input
              min="1"
              max="${maxUsableReward}"
              step="1"
              value="${displayAmount}"
              aria-label="Reward balance amount to use"
            />
            <span class="reward-wallet-max">Max: ${formatINR(maxUsableReward)}</span>
          </div>
        `
            : ""
        }
        <p class="reward-wallet-status">${statusHtml}</p>
      `;
    });
  }

  function formatPackingSummaryLabel(totalPackingCharge, packedItemCount, multiplySymbol = "×") {
    if (totalPackingCharge <= 0 || packedItemCount <= 0) {
      return "Packing Charges";
    }
    const perPackRate = Math.round((totalPackingCharge / packedItemCount) * 100) / 100;
    return `Packing Charges (₹${perPackRate} ${multiplySymbol} ${packedItemCount} items)`;
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function slugifyId(name, index, usedIds) {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || `item-${index + 1}`;
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidate);
    return candidate;
  }

  function getRowFieldCaseInsensitive(row, fieldName) {
    if (!row || typeof row !== "object") return undefined;
    const target = String(fieldName || "").trim().toLowerCase();
    if (row[fieldName] !== undefined) return row[fieldName];
    const matchedKey = Object.keys(row).find(
      (key) => key.trim().toLowerCase() === target && row[key] !== undefined
    );
    return matchedKey ? row[matchedKey] : undefined;
  }

  function parsePackingPerPack(rawPacking) {
    if (rawPacking === true) return PACKING_CHARGE_PER_PACK;
    if (rawPacking === false || rawPacking === null || rawPacking === undefined) return 0;
    const str = String(rawPacking).trim().toLowerCase();
    if (!str || str === "no" || str === "false" || str === "0") return 0;
    if (str === "yes" || str === "true") return PACKING_CHARGE_PER_PACK;
    const num = Number(str);
    if (Number.isFinite(num) && num > 0) return num;
    return 0;
  }

  function extractDriveFileId(url) {
    const str = String(url || "").trim();
    if (!str) return "";
    if (!/drive\.google\.com|docs\.google\.com|googleusercontent\.com/i.test(str)) {
      return "";
    }
    const match =
      str.match(/\/file\/d\/([-\w]{25,})/i) ||
      str.match(/[?&]id=([-\w]{25,})/i) ||
      str.match(/\/d\/([-\w]{25,})/i) ||
      str.match(/([-\w]{25,})/);
    return match ? match[1] : "";
  }

  function getDirectDriveImageUrl(url) {
    const str = String(url || "").trim();
    if (!str) return "";
    const fileId = extractDriveFileId(str);
    if (fileId) {
      return `https://lh3.googleusercontent.com/d/${fileId}=w1000`;
    }
    return str;
  }

  function findBannerSettingValue(settings) {
    if (!settings || typeof settings !== "object") return "";
    if (settings["Banner Image"] !== undefined && String(settings["Banner Image"]).trim()) {
      return String(settings["Banner Image"]).trim();
    }
    const matchedKey = Object.keys(settings).find(
      (key) => key.toLowerCase().includes("banner") && String(settings[key] ?? "").trim() !== ""
    );
    return matchedKey ? String(settings[matchedKey]).trim() : "";
  }

  function normalizeApiProducts(rawData) {
    const rows = Array.isArray(rawData)
      ? rawData
      : Array.isArray(rawData?.data)
        ? rawData.data
        : Array.isArray(rawData?.products)
          ? rawData.products
          : Array.isArray(rawData?.items)
            ? rawData.items
            : Array.isArray(rawData?.value)
              ? rawData.value
              : [];

    const usedIds = new Set();
    const normalized = [];

    rows.forEach((row, index) => {
      if (!row || typeof row !== "object") return;
      const name = String(row["Name"] ?? "").trim();
      if (!name) return;

      const rawCategory =
        row["Category"] ??
        row["Category "] ??
        row["category"] ??
        getRowFieldCaseInsensitive(row, "Category");
      const category = String(rawCategory ?? "").trim();
      const rawImage = String(
        row["Image"] ?? row["image"] ?? getRowFieldCaseInsensitive(row, "Image") ?? ""
      ).trim();
      const image = getDirectDriveImageUrl(rawImage) || FALLBACK_VEGGIE_IMAGE;
      const sellType = String(row["Sell Type"] ?? "Weight").trim() || "Weight";
      const inStockRaw = String(row["In Stock"] ?? "Yes").trim().toLowerCase();
      const inStock = inStockRaw !== "no" && inStockRaw !== "false" && inStockRaw !== "0";

      const unit = String(row["Unit"] ?? row["Unit 1"] ?? "").trim();
      const basePrice = Number(row["Price"] ?? row["Price 1"]);
      if (!unit || !Number.isFinite(basePrice) || basePrice < 0) return;

      const id = slugifyId(name, index, usedIds);
      const isWeight = sellType.toLowerCase() === "weight";
      const baseGrams = isWeight ? parseGramsFromUnit(unit) : null;
      const pricePerGram = isWeight ? basePrice / baseGrams : 0;
      const ratePer100g = isWeight ? Math.round(pricePerGram * 100 * 100) / 100 : 0;
      const rawPacking =
        row["Packing"] ?? row["Packing "] ?? row["packing"] ?? getRowFieldCaseInsensitive(row, "Packing");
      const packingPerPack = parsePackingPerPack(rawPacking);

      normalized.push({
        id,
        name,
        category,
        image,
        sellType,
        isWeight,
        unit,
        basePrice,
        baseGrams,
        pricePerGram,
        ratePer100g,
        packingPerPack,
        inStock,
        badge: !inStock ? "Out of Stock" : isWeight ? "Fresh Cut" : "Ready Pack",
        description: isWeight
          ? "Triple-washed, uniformly cut & packed fresh on order."
          : "Triple-washed, hygienically packed & ready to use."
      });
    });

    return normalized;
  }

  async function fetchSettings() {
    if (!heroBannerImg) return;
    heroBannerImg.referrerPolicy = "no-referrer";

    let bannerUrl = FALLBACK_BANNER_IMAGE;
    try {
      const response = await fetch(`${GOOGLE_SCRIPT_URL}?action=settings`, { method: "GET" });
      if (response.ok) {
        const data = await response.json();
        const rawBanner = findBannerSettingValue(data?.settings);
        const directBanner = getDirectDriveImageUrl(rawBanner);
        if (directBanner) {
          bannerUrl = directBanner;
        }
      }
    } catch {
      // Keep fallback hero banner image if offline
    }

    const fileId = extractDriveFileId(bannerUrl);
    delete heroBannerImg.dataset.thumbFallbackTried;
    delete heroBannerImg.dataset.bannerDefaultTried;
    delete heroBannerImg.dataset.fallbackApplied;
    if (fileId) {
      heroBannerImg.dataset.driveId = fileId;
    } else {
      delete heroBannerImg.dataset.driveId;
    }
    heroBannerImg.src = bannerUrl;
  }

  async function fetchProducts() {
    isLoadingProducts = true;
    productsLoadError = "";
    renderProducts();

    try {
      const response = await fetch(GOOGLE_SCRIPT_URL, { method: "GET" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rawData = await response.json();
      products = normalizeApiProducts(rawData);

      products.forEach((product) => {
        const existing = cardSelections[product.id];
        if (product.isWeight) {
          const grams =
            existing && Number.isFinite(existing.grams) && existing.grams >= 100
              ? existing.grams
              : 250;
          cardSelections[product.id] = {
            grams,
            qty: existing ? existing.qty : 1
          };
        } else {
          cardSelections[product.id] = {
            weight: product.unit,
            qty: existing ? existing.qty : 1
          };
        }
      });

      reconcileCartWithProducts();
    } catch {
      products = [];
      productsLoadError = "Could not load fresh veggies right now. Please try again.";
    } finally {
      isLoadingProducts = false;
      renderCategoryTabs();
      renderProducts();
      renderCart();
    }
  }

  // Filtering & Rendering Products
  function getUniqueCategories() {
    const seen = new Set();
    const list = [];
    products.forEach((product) => {
      const cat = String(product.category || "").trim();
      if (!cat) return;
      if (!seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    });
    return ["All", ...list];
  }

  function renderCategoryTabs() {
    const categories = getUniqueCategories();
    if (activeCategory !== "All" && !categories.includes(activeCategory)) {
      activeCategory = "All";
    }

    if (categoryTabsContainer) {
      categoryTabsContainer.innerHTML = categories
        .map((cat) => {
          const isMatch = cat === activeCategory;
          const safeCat = escapeHtml(cat);
          return `<button type="button" class="cat-tab${isMatch ? " active" : ""}" role="tab" aria-selected="${isMatch ? "true" : "false"}" data-category="${safeCat}">${safeCat}</button>`;
        })
        .join("");
    }

    const navHtml = categories
      .map((cat) => {
        const isMatch = cat === activeCategory;
        const safeCat = escapeHtml(cat);
        return `<a href="#products" class="nav-cat-link${isMatch ? " active" : ""}" data-category="${safeCat}">${safeCat}</a>`;
      })
      .join("");

    if (desktopNavCategories) desktopNavCategories.innerHTML = navHtml;
    if (mobileNavCategories) mobileNavCategories.innerHTML = navHtml;
  }

  function getFilteredProducts() {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory = activeCategory === "All" || product.category === activeCategory;
      const matchesSearch =
        !q ||
        product.name.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q) ||
        product.description.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }

  function syncCategoryUI() {
    document.querySelectorAll(".cat-tab").forEach((tab) => {
      const isMatch = tab.dataset.category === activeCategory;
      tab.classList.toggle("active", isMatch);
      tab.setAttribute("aria-selected", String(isMatch));
    });
    document.querySelectorAll(".nav-cat-link").forEach((link) => {
      link.classList.toggle("active", link.dataset.category === activeCategory);
    });
  }

  function renderProducts() {
    if (isLoadingProducts) {
      emptyCatalog.hidden = true;
      productCountText.textContent = "Loading menu...";
      productGrid.innerHTML = `
        <div class="catalog-loading" role="status" aria-live="polite">
          <span class="loading-spinner" aria-hidden="true"></span>
          <p>Loading fresh veggies...</p>
        </div>
      `;
      return;
    }

    if (productsLoadError) {
      emptyCatalog.hidden = true;
      productCountText.textContent = "Menu unavailable";
      productGrid.innerHTML = `
        <div class="catalog-loading" role="alert">
          <p>${escapeHtml(productsLoadError)}</p>
          <button type="button" class="btn btn-primary" data-action="retry-load-products">
            Retry Loading
          </button>
        </div>
      `;
      return;
    }

    const items = getFilteredProducts();
    productCountText.textContent = `Showing ${items.length} ${items.length === 1 ? "item" : "items"}`;

    if (items.length === 0) {
      productGrid.innerHTML = "";
      emptyCatalog.hidden = false;
      return;
    }

    emptyCatalog.hidden = true;
    productGrid.innerHTML = items
      .map((product) => {
        const selection =
          cardSelections[product.id] ||
          (product.isWeight ? { grams: 250, qty: 1 } : { weight: product.unit, qty: 1 });
        const selectedLabel = product.isWeight
          ? formatWeightLabel(selection.grams)
          : product.unit;
        const cardTotal = getCardTotalPrice(product, selection);
        const inCartQty = getCartQtyForVariant(product.id, selectedLabel);

        const packingNoteMarkup =
          product.packingPerPack > 0
            ? `<span class="product-packing-note">+ ₹${product.packingPerPack} packing/pack</span>`
            : "";

        const optionsMarkup = product.isWeight
          ? `
              <div class="product-options">
                <div class="product-price-row">
                  <span class="product-rate-hint">${formatINR(product.ratePer100g)} / 100g</span>
                  <span class="product-price" data-price-el="${escapeHtml(product.id)}">${formatINR(cardTotal)}</span>
                </div>
                ${packingNoteMarkup}
                <div class="weight-presets" role="group" aria-label="Quick weight options for ${escapeHtml(product.name)}">
                  ${[100, 250, 500, 1000]
                    .map(
                      (g) => `
                        <button
                          type="button"
                          class="weight-preset-btn ${selection.grams === g ? "active" : ""}"
                          data-action="select-preset-weight"
                          data-id="${escapeHtml(product.id)}"
                          data-grams="${g}"
                          ${product.inStock ? "" : "disabled"}
                        >${g === 1000 ? "1kg" : `${g}g`}</button>
                      `
                    )
                    .join("")}
                </div>
                <div class="custom-weight-row">
                  <div class="custom-weight-label-wrap">
                    <label for="custom-weight-${escapeHtml(product.id)}">Custom Weight (g)</label>
                    <span class="custom-weight-min">Min. 100g</span>
                  </div>
                  <div class="custom-weight-input-wrap">
                    <input
                      type="number"
                      id="custom-weight-${escapeHtml(product.id)}"
                      class="custom-weight-input"
                      data-action="custom-weight-input"
                      data-id="${escapeHtml(product.id)}"
                      min="100"
                      step="50"
                      value="${selection.grams}"
                      ${product.inStock ? "" : "disabled"}
                    />
                    <span class="custom-weight-unit">g</span>
                  </div>
                </div>
              </div>
            `
          : `
              <div class="product-options">
                <div class="pcs-unit-row">
                  <span class="pcs-unit-pill">${escapeHtml(product.unit)}</span>
                  <span class="product-price" data-price-el="${escapeHtml(product.id)}">${formatINR(cardTotal)}</span>
                </div>
                <span class="product-rate-hint">${formatINR(Math.round(product.basePrice))} / ${escapeHtml(product.unit)}</span>
                ${packingNoteMarkup}
              </div>
            `;

        const cardImageSrc = getDirectDriveImageUrl(product.image) || FALLBACK_VEGGIE_IMAGE;
        const cardDriveId = extractDriveFileId(cardImageSrc);

        return `
          <article class="product-card ${product.inStock ? "" : "is-out-of-stock"}" data-product-id="${escapeHtml(product.id)}">
            <div class="product-media">
              <img
                src="${escapeHtml(cardImageSrc)}"
                alt="${escapeHtml(product.name)}"
                loading="lazy"
                referrerpolicy="no-referrer"
                ${cardDriveId ? `data-drive-id="${escapeHtml(cardDriveId)}"` : ""}
              />
              <span class="product-badge ${product.inStock ? "" : "out-of-stock"}">${escapeHtml(product.badge)}</span>
              <span
                class="product-in-cart-pill"
                data-in-cart-pill="${escapeHtml(product.id)}"
                ${product.inStock && inCartQty > 0 ? "" : "hidden"}
              >${inCartQty} in cart</span>
            </div>
            <div class="product-body">
              ${product.category ? `<span class="product-category-label">${escapeHtml(product.category)}</span>` : ""}
              <h3 class="product-title">${escapeHtml(product.name)}</h3>
              <p class="product-desc">${escapeHtml(product.description)}</p>

              ${optionsMarkup}

              <div class="product-actions">
                <div class="qty-stepper" aria-label="Quantity selector for ${escapeHtml(product.name)}">
                  <button
                    type="button"
                    class="qty-btn"
                    data-action="card-qty-dec"
                    data-id="${escapeHtml(product.id)}"
                    aria-label="Decrease quantity"
                    ${product.inStock ? "" : "disabled"}
                  >&minus;</button>
                  <span class="qty-value" data-card-qty="${escapeHtml(product.id)}">${selection.qty}</span>
                  <button
                    type="button"
                    class="qty-btn"
                    data-action="card-qty-inc"
                    data-id="${escapeHtml(product.id)}"
                    aria-label="Increase quantity"
                    ${product.inStock ? "" : "disabled"}
                  >+</button>
                </div>

                <button
                  type="button"
                  class="btn btn-primary add-cart-btn"
                  data-action="add-to-cart"
                  data-id="${escapeHtml(product.id)}"
                  ${product.inStock ? "" : "disabled"}
                >
                  Add to Cart
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function updateCardLiveUI(productId) {
    const product = getProductById(productId);
    const selection = cardSelections[productId];
    if (!product || !selection) return;

    const card = productGrid.querySelector(`.product-card[data-product-id="${CSS.escape(productId)}"]`);
    if (!card) return;

    const priceEl = card.querySelector(`[data-price-el="${CSS.escape(productId)}"]`);
    if (priceEl) {
      priceEl.textContent = formatINR(getCardTotalPrice(product, selection));
    }

    const qtyEl = card.querySelector(`[data-card-qty="${CSS.escape(productId)}"]`);
    if (qtyEl) {
      qtyEl.textContent = String(selection.qty);
    }

    if (product.isWeight) {
      card.querySelectorAll('[data-action="select-preset-weight"]').forEach((btn) => {
        btn.classList.toggle("active", Number(btn.dataset.grams) === selection.grams);
      });
    }

    const selectedLabel = product.isWeight ? formatWeightLabel(selection.grams) : product.unit;
    const inCartQty = getCartQtyForVariant(productId, selectedLabel);
    const inCartPill = card.querySelector(`[data-in-cart-pill="${CSS.escape(productId)}"]`);
    if (inCartPill) {
      if (product.inStock && inCartQty > 0) {
        inCartPill.hidden = false;
        inCartPill.textContent = `${inCartQty} in cart`;
      } else {
        inCartPill.hidden = true;
      }
    }
  }

  // Cart Operations
  function addToCart(productId, weightLabel, qty, unitPrice, grams = null) {
    const product = getProductById(productId);
    if (!product || !product.inStock) return;

    const packingPerPack = product.packingPerPack;
    const existing = cart.find((item) => item.id === productId && item.weight === weightLabel);
    if (existing) {
      existing.qty += qty;
      existing.unitPrice = unitPrice;
      existing.packingPerPack = packingPerPack;
      if (grams !== null) existing.grams = grams;
    } else {
      const entry = { id: productId, weight: weightLabel, qty, unitPrice, packingPerPack };
      if (grams !== null) entry.grams = grams;
      cart.push(entry);
    }
    saveCart();
    checkCouponMinOrderAfterCartChange();
    renderCart();
    renderProducts();

    showToast(`Added ${qty} × ${product.name} (${weightLabel}) to cart`);
  }

  function updateCartItemQty(productId, weight, delta) {
    const index = cart.findIndex((item) => item.id === productId && item.weight === weight);
    if (index === -1) return;

    cart[index].qty += delta;
    if (cart[index].qty <= 0) {
      cart.splice(index, 1);
    }
    saveCart();
    checkCouponMinOrderAfterCartChange();
    renderCart();
    renderProducts();
  }

  function removeCartItem(productId, weight) {
    cart = cart.filter((item) => !(item.id === productId && item.weight === weight));
    saveCart();
    checkCouponMinOrderAfterCartChange();
    renderCart();
    renderProducts();
  }

  function renderCart() {
    const {
      totalItems,
      packedItemCount,
      subtotal,
      totalPackingCharge,
      distanceKm,
      distanceCharge,
      deliveryFee,
      deliveryMode,
      fastDeliveryFee,
      freeDeliveryByCoupon,
      discountAmount,
      appliedCouponCode,
      rewardUsed,
      total
    } = getCartTotals();

    cartCountBadge.textContent = String(totalItems);
    cartItemSummary.textContent = `${totalItems} ${totalItems === 1 ? "item" : "items"} selected`;

    cartSubtotalEl.textContent = formatINR(subtotal);
    cartPackingLabelEl.textContent = formatPackingSummaryLabel(
      totalPackingCharge,
      packedItemCount,
      "×"
    );
    cartPackingFeeEl.textContent = formatINR(totalPackingCharge);

    if (subtotal === 0) {
      cartDeliveryFeeEl.textContent = "₹0";
    } else if (deliveryFee === 0) {
      const freeLabel = freeDeliveryByCoupon
        ? `FREE (Coupon: ${escapeHtml(appliedCouponCode)})`
        : "FREE";
      cartDeliveryFeeEl.innerHTML = `<del class="strike-fee">${formatINR(distanceCharge)}</del><span class="free-fee-tag">${freeLabel}</span>`;
    } else if (distanceKm !== null) {
      cartDeliveryFeeEl.textContent = `${formatINR(distanceCharge)} (${distanceKm.toFixed(1)} km @ ₹${RATE_PER_KM}/km)`;
    } else {
      cartDeliveryFeeEl.textContent = formatINR(distanceCharge);
    }

    if (cartFastDeliveryLabelEl && cartFastDeliveryFeeEl) {
      if (subtotal === 0) {
        cartFastDeliveryLabelEl.textContent = "Fast Delivery Fee (30 Mins)";
        cartFastDeliveryFeeEl.textContent = "₹0";
        if (cartFastDeliveryTipEl) cartFastDeliveryTipEl.hidden = true;
      } else if (deliveryMode === "fast") {
        cartFastDeliveryLabelEl.textContent = "Fast Delivery Fee (30 Mins)";
        cartFastDeliveryFeeEl.textContent = formatINR(fastDeliveryFee);
        if (cartFastDeliveryTipEl) {
          cartFastDeliveryTipEl.textContent = `Switch to Pre-Order at Checkout to save ₹${FAST_DELIVERY_EXTRA}`;
          cartFastDeliveryTipEl.hidden = false;
        }
      } else {
        cartFastDeliveryLabelEl.textContent = "Fast Delivery Fee";
        cartFastDeliveryFeeEl.textContent = "₹0 (Scheduled Pre-Order)";
        if (cartFastDeliveryTipEl) cartFastDeliveryTipEl.hidden = true;
      }
    }

    if (cartDiscountRowEl && cartDiscountLabelEl && cartDiscountAmountEl) {
      if (discountAmount > 0 && appliedCouponCode) {
        cartDiscountLabelEl.textContent = `Coupon Discount (${appliedCouponCode})`;
        cartDiscountAmountEl.textContent = `- ${formatINR(discountAmount)}`;
        cartDiscountRowEl.hidden = false;
      } else {
        cartDiscountRowEl.hidden = true;
      }
    }

    if (cartRewardRowEl && cartRewardAmountEl) {
      if (rewardUsed > 0) {
        cartRewardAmountEl.textContent = `- ${formatINR(rewardUsed)}`;
        cartRewardRowEl.hidden = false;
      } else {
        cartRewardRowEl.hidden = true;
      }
    }

    cartTotalEl.textContent = formatINR(total);
    openCheckoutBtn.disabled = cart.length === 0;
    syncAllCouponUIs();
    syncAllRewardWalletUIs();

    if (editingOrder && editingOrder.orderId) {
      cartEditBanner.hidden = false;
      cartEditLabel.textContent = `Editing Order #${editingOrder.orderId}`;
    } else {
      cartEditBanner.hidden = true;
    }

    if (subtotal === 0) {
      cartDeliveryNote.textContent = `Free delivery on orders ₹${FREE_DELIVERY_THRESHOLD} & above`;
    } else if (freeDeliveryByCoupon) {
      cartDeliveryNote.textContent = `Yay! Free Delivery unlocked with coupon ${appliedCouponCode}!`;
    } else if (subtotal < FREE_DELIVERY_THRESHOLD) {
      const remaining = FREE_DELIVERY_THRESHOLD - subtotal;
      cartDeliveryNote.textContent = `Add ${formatINR(remaining)} more to save ${formatINR(distanceCharge)} delivery fee!`;
    } else {
      cartDeliveryNote.textContent = "Yay! You unlocked FREE Delivery!";
    }

    if (cart.length === 0) {
      cartItemsContainer.innerHTML = `
        <div class="cart-empty">
          <div class="cart-empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M6 6h15l-1.5 9h-12z" stroke-linejoin="round" />
              <path d="M6 6L5 3H2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
          <p><strong>Your cart is empty</strong></p>
          <p>Add freshly chopped veggies from the menu to get started.</p>
        </div>
      `;
      return;
    }

    cartItemsContainer.innerHTML = cart
      .map((item) => {
        const product = getProductById(item.id);
        if (!product) return "";
        const unitPrice = getCartItemUnitPrice(item, product);
        const lineTotal = unitPrice * item.qty;

        const cartImageSrc = getDirectDriveImageUrl(product.image) || FALLBACK_VEGGIE_IMAGE;
        const cartDriveId = extractDriveFileId(cartImageSrc);

        return `
          <div class="cart-item">
            <img
              class="cart-item-img"
              src="${escapeHtml(cartImageSrc)}"
              alt="${escapeHtml(product.name)}"
              referrerpolicy="no-referrer"
              ${cartDriveId ? `data-drive-id="${escapeHtml(cartDriveId)}"` : ""}
            />
            <div class="cart-item-details">
              <div class="cart-item-top">
                <div>
                  <h3 class="cart-item-name">${escapeHtml(product.name)}</h3>
                  <span class="cart-item-meta">${escapeHtml(item.weight)} &bull; ${formatINR(unitPrice)} each</span>
                </div>
                <button
                  type="button"
                  class="cart-remove-btn"
                  data-action="remove-cart-item"
                  data-id="${escapeHtml(item.id)}"
                  data-weight="${escapeHtml(item.weight)}"
                  aria-label="Remove ${escapeHtml(product.name)} (${escapeHtml(item.weight)})"
                >Remove</button>
              </div>
              <div class="cart-item-bottom">
                <div class="qty-stepper cart-item-stepper">
                  <button
                    type="button"
                    class="qty-btn"
                    data-action="cart-qty-dec"
                    data-id="${escapeHtml(item.id)}"
                    data-weight="${escapeHtml(item.weight)}"
                    aria-label="Decrease quantity"
                  >&minus;</button>
                  <span class="qty-value">${item.qty}</span>
                  <button
                    type="button"
                    class="qty-btn"
                    data-action="cart-qty-inc"
                    data-id="${escapeHtml(item.id)}"
                    data-weight="${escapeHtml(item.weight)}"
                    aria-label="Increase quantity"
                  >+</button>
                </div>
                <span class="cart-item-price">${formatINR(lineTotal)}</span>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Drawer & Modal Controls
  function syncOverlayVisibility() {
    const anyOpen =
      cartDrawer.classList.contains("open") ||
      !checkoutModal.hidden ||
      !myOrdersModal.hidden ||
      !authModal.hidden ||
      !profileModal.hidden ||
      (installGuideModal && !installGuideModal.hidden);
    overlay.hidden = !anyOpen;
  }

  function openCartDrawer() {
    cartDrawer.classList.add("open");
    cartDrawer.setAttribute("aria-hidden", "false");
    cartToggleBtn.setAttribute("aria-expanded", "true");
    applyPendingReferralPreFill();
    syncAllCouponUIs();
    syncOverlayVisibility();
    refreshCurrentUserProfile();
  }

  function closeCartDrawer() {
    cartDrawer.classList.remove("open");
    cartDrawer.setAttribute("aria-hidden", "true");
    cartToggleBtn.setAttribute("aria-expanded", "false");
    syncOverlayVisibility();
  }

  function renderCheckoutSummary() {
    const {
      packedItemCount,
      subtotal,
      totalPackingCharge,
      distanceKm,
      distanceCharge,
      deliveryFee,
      deliveryMode,
      fastDeliveryFee,
      freeDeliveryByCoupon,
      discountAmount,
      appliedCouponCode,
      rewardUsed,
      total
    } = getCartTotals();
    const listItems = cart
      .map((item) => {
        const product = getProductById(item.id);
        if (!product) return "";
        const lineTotal = getCartItemUnitPrice(item, product) * item.qty;
        return `
          <li>
            <span>${escapeHtml(product.name)} (${escapeHtml(item.weight)}) &times; ${item.qty}</span>
            <strong>${formatINR(lineTotal)}</strong>
          </li>
        `;
      })
      .join("");

    let deliveryDisplay = "₹0";
    if (subtotal > 0) {
      if (deliveryFee === 0) {
        const freeLabel = freeDeliveryByCoupon
          ? `FREE (Coupon: ${escapeHtml(appliedCouponCode)})`
          : "FREE";
        deliveryDisplay = `<del class="strike-fee">${formatINR(distanceCharge)}</del><span class="free-fee-tag">${freeLabel}</span>`;
      } else if (distanceKm !== null) {
        deliveryDisplay = `${formatINR(distanceCharge)} (${distanceKm.toFixed(1)} km @ ₹${RATE_PER_KM}/km)`;
      } else {
        deliveryDisplay = formatINR(distanceCharge);
      }
    }

    const fastFeeRowHtml =
      subtotal > 0
        ? deliveryMode === "fast"
          ? `
        <div class="checkout-bill-row">
          <span>Fast Delivery Fee (30 Mins)</span>
          <span>${formatINR(fastDeliveryFee)}</span>
        </div>
        <div class="fast-delivery-tip checkout-fast-tip">Switch to Pre-Order at Checkout to save ₹${FAST_DELIVERY_EXTRA}</div>
      `
          : `
        <div class="checkout-bill-row">
          <span>Fast Delivery Fee</span>
          <span>₹0 (Scheduled Pre-Order)</span>
        </div>
      `
        : "";

    const discountRowHtml =
      discountAmount > 0 && appliedCouponCode
        ? `
        <div class="checkout-bill-row checkout-discount-row">
          <span>Coupon Discount (${escapeHtml(appliedCouponCode)})</span>
          <span>- ${formatINR(discountAmount)}</span>
        </div>
      `
        : "";

    const rewardRowHtml =
      rewardUsed > 0
        ? `
        <div class="checkout-bill-row checkout-discount-row">
          <span>Referral Reward Used</span>
          <span>- ${formatINR(rewardUsed)}</span>
        </div>
      `
        : "";

    const packingLabel = escapeHtml(
      formatPackingSummaryLabel(totalPackingCharge, packedItemCount, "×")
    );

    checkoutOrderSummary.innerHTML = `
      <h3>Order Summary</h3>
      <ul class="checkout-order-list">${listItems}</ul>
      <div class="checkout-bill-breakdown">
        <div class="checkout-bill-row">
          <span>Item Subtotal</span>
          <span>${formatINR(subtotal)}</span>
        </div>
        <div class="checkout-bill-row">
          <span>${packingLabel}</span>
          <span>${formatINR(totalPackingCharge)}</span>
        </div>
        <div class="checkout-bill-row">
          <span>Delivery Fee</span>
          <span>${deliveryDisplay}</span>
        </div>
        ${fastFeeRowHtml}
        ${discountRowHtml}
        ${rewardRowHtml}
        <div class="checkout-order-total">
          <span>Grand Total</span>
          <span>${formatINR(total)}</span>
        </div>
      </div>
    `;
  }

  function syncCheckoutPinVisibility() {
    checkoutPinGroup.hidden = !saveProfileOnCheckout.checked;
    if (!saveProfileOnCheckout.checked) {
      checkoutPinError.textContent = "";
      checkoutPinInput.classList.remove("invalid");
    }
  }

  function getDeliveryMode() {
    return scheduleModeScheduled && scheduleModeScheduled.checked ? "scheduled" : "fast";
  }

  function openCheckoutModal() {
    if (cart.length === 0) return;
    closeCartDrawer();
    closeMyOrdersModal();
    closeAuthModal();
    closeProfileModal();
    if (scheduleDaySelect && scheduleDaySelect.options.length === 0) {
      populateScheduleDayOptions();
    }
    syncScheduleUI();
    renderCheckoutSummary();
    checkoutExpressBanner.hidden = false;
    checkoutOrderSummary.hidden = false;
    if (checkoutCouponBox) checkoutCouponBox.hidden = false;
    checkoutForm.hidden = false;
    orderSentBox.hidden = true;
    clearFieldErrors();

    if (editingOrder && editingOrder.orderId) {
      whatsappSubmitBtn.textContent = "Save Updated Order";
      customerNameInput.value = currentUser?.name || "";
      customerMobileInput.value = editingOrder.mobile || currentUser?.mobile || "";
      deliveryAddressInput.value = editingOrder.address || currentUser?.address || "";
      guestSaveProfileGroup.hidden = true;
    } else {
      whatsappSubmitBtn.innerHTML = defaultWhatsappBtnHtml;
      if (currentUser) {
        customerNameInput.value = currentUser.name;
        customerMobileInput.value = currentUser.mobile;
        deliveryAddressInput.value = currentUser.address;
        guestSaveProfileGroup.hidden = true;
      } else {
        guestSaveProfileGroup.hidden = false;
        saveProfileOnCheckout.checked = true;
        checkoutPinInput.value = "";
        syncCheckoutPinVisibility();
      }
    }

    applyPendingReferralPreFill();
    syncAllLocationUIs();
    syncAllCouponUIs();
    syncAllRewardWalletUIs();
    checkoutModal.hidden = false;
    syncOverlayVisibility();
    ensureUserLocationDistance();
    refreshCurrentUserProfile();
    customerNameInput.focus();
  }

  const SCHEDULE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const SCHEDULE_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function formatDateDDMMYYYY(date) {
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const yyyy = date.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }

  function formatDateShortDayMonth(date) {
    return `${date.getDate()} ${SCHEDULE_MONTHS[date.getMonth()]}`;
  }

  function populateScheduleDayOptions() {
    if (!scheduleDaySelect) return;
    const baseDate = new Date();
    const offsets = [1, 2, 3, 4]; // Tomorrow (default) followed by next 3 days (no same-day pre-orders)
    scheduleDaySelect.innerHTML = offsets
      .map((offset, idx) => {
        const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offset);
        const ddMmYyyy = formatDateDDMMYYYY(d);
        const shortDate = formatDateShortDayMonth(d);
        const dayTag = offset === 1 ? "Tomorrow" : SCHEDULE_WEEKDAYS[d.getDay()];
        const label = `${dayTag}, ${shortDate}`;
        return `<option value="${ddMmYyyy}" data-day-tag="${escapeHtml(dayTag)}" data-short-date="${escapeHtml(shortDate)}"${idx === 0 ? " selected" : ""}>${escapeHtml(label)}</option>`;
      })
      .join("");
  }

  function syncScheduleUI() {
    const isScheduled = Boolean(scheduleModeScheduled && scheduleModeScheduled.checked);
    if (scheduleInstantCard) scheduleInstantCard.classList.toggle("active", !isScheduled);
    if (schedulePreorderCard) schedulePreorderCard.classList.toggle("active", isScheduled);
    if (scheduleFieldsRow) scheduleFieldsRow.hidden = !isScheduled;
  }

  function handleScheduleModeChange() {
    syncScheduleUI();
    renderCart();
    if (!checkoutModal.hidden) {
      renderCheckoutSummary();
    }
  }

  function resetScheduleToDefault() {
    populateScheduleDayOptions();
    if (scheduleModeInstant) scheduleModeInstant.checked = true;
    if (scheduleModeScheduled) scheduleModeScheduled.checked = false;
    if (scheduleTimeSelect) scheduleTimeSelect.value = "08:00 AM";
    syncScheduleUI();
  }

  function getSelectedScheduleDetails() {
    const now = new Date();
    const todayStr = formatDateDDMMYYYY(now);
    const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowStr = formatDateDDMMYYYY(tomorrowDate);
    if (!scheduleModeScheduled || !scheduleModeScheduled.checked) {
      return {
        isPreOrder: false,
        scheduleDate: todayStr,
        scheduleLabel: "Instant (30 Mins)"
      };
    }

    const selectedOpt = scheduleDaySelect?.selectedOptions?.[0];
    const scheduleDate = selectedOpt?.value || tomorrowStr;
    const dayTag = selectedOpt?.dataset?.dayTag || "Tomorrow";
    const shortDate = selectedOpt?.dataset?.shortDate || "";
    const preferredTime = scheduleTimeSelect?.value || "08:00 AM";
    const datePart = shortDate ? `${dayTag} (${shortDate})` : dayTag;

    return {
      isPreOrder: true,
      scheduleDate,
      scheduleLabel: `Pre-Order: ${datePart} at ${preferredTime}`
    };
  }

  function buildStructuredCartItems() {
    return cart.map((item) => {
      const product = getProductById(item.id);
      const name = product ? product.name : item.name || item.id;
      const unitLabel = item.unitLabel || item.weight;
      const grams = product?.isWeight
        ? Number.isFinite(item.grams) && item.grams > 0
          ? item.grams
          : parseGramsFromUnit(unitLabel)
        : Number.isFinite(item.grams) && item.grams > 0
          ? item.grams
          : 0;
      return {
        name,
        unitLabel,
        grams: grams || 0,
        qty: item.qty
      };
    });
  }

  function closeCheckoutModal() {
    checkoutModal.hidden = true;
    checkoutForm.hidden = false;
    checkoutExpressBanner.hidden = false;
    checkoutOrderSummary.hidden = false;
    if (checkoutCouponBox) checkoutCouponBox.hidden = false;
    whatsappSubmitBtn.innerHTML = defaultWhatsappBtnHtml;
    syncOverlayVisibility();
  }

  // My Orders Modal (Active Live Orders + Completed Orders Toggle + Edit/Cancel)
  function stopOrdersAutoRefresh() {
    if (ordersRefreshInterval) {
      clearInterval(ordersRefreshInterval);
      ordersRefreshInterval = null;
    }
  }

  function getOrderStepIndex(rawStatus) {
    const normalized = String(rawStatus || "").trim().toLowerCase();
    if (normalized.includes("delivered")) return 3;
    if (
      normalized.includes("out for delivery") ||
      normalized.includes("dispatched") ||
      normalized.includes("on the way")
    ) {
      return 2;
    }
    if (
      normalized.includes("chopping") ||
      normalized.includes("packing") ||
      normalized.includes("preparing") ||
      normalized.includes("accepted")
    ) {
      return 1;
    }
    return 0;
  }

  function isCompletedOrCancelledStatus(rawStatus) {
    const normalized = String(rawStatus || "").trim().toLowerCase();
    return (
      normalized.includes("delivered") ||
      normalized.includes("cancelled") ||
      normalized.includes("canceled")
    );
  }

  function renderProgressTrackerHtml(stepIndex) {
    const fillPercent = (stepIndex / (ORDER_STAGES.length - 1)) * 100;
    const checkSvg = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true">
        <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    `;

    const stepsHtml = ORDER_STAGES.map((stage, index) => {
      const isCompleted = index < stepIndex || (stepIndex === ORDER_STAGES.length - 1 && index === stepIndex);
      const isActive = index === stepIndex && !isCompleted;
      const stateClass = isCompleted ? "completed" : isActive ? "active" : "";
      const circleContent = isCompleted || isActive ? checkSvg : String(index + 1);

      return `
        <div class="progress-step ${stateClass}">
          <div class="step-circle">${circleContent}</div>
          <span class="step-label">${escapeHtml(stage)}</span>
        </div>
      `;
    }).join("");

    return `
      <div class="progress-card" aria-label="Order progress">
        <div class="progress-tracker">
          <div class="progress-line-bg" aria-hidden="true">
            <div class="progress-line-fill" style="width: ${fillPercent}%"></div>
          </div>
          ${stepsHtml}
        </div>
      </div>
    `;
  }

  function syncOrdersModeUI() {
    if (ordersViewMode === "active") {
      toggleOrdersModeBtn.textContent = "Completed Orders";
      myOrdersSubtitle.textContent = "Live orders & real-time 4-step progress.";
    } else {
      toggleOrdersModeBtn.textContent = "Active Orders";
      myOrdersSubtitle.textContent = "Past delivered & cancelled orders.";
    }
  }

  function renderFormattedOrderDetails(rawItemsStr) {
    const raw = String(rawItemsStr || "").trim();
    if (!raw || raw === "—") {
      return `
        <div class="order-items-block">
          <span class="order-section-eyebrow">ITEMS</span>
          <p class="order-items-empty">—</p>
        </div>
      `;
    }

    const segments = raw
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    const itemsSegment = segments[0] || "";
    const chargeSegments = segments.slice(1);

    const parsedItems = itemsSegment
      .split(/\s*(?:,|\r?\n)\s*/)
      .map((item) => item.trim())
      .filter(Boolean);

    const itemsRowsHtml = parsedItems
      .map((itemStr) => {
        const qtyMatch = itemStr.match(/^(.*?)\s*[x×]\s*(\d+)\s*$/i);
        const itemName = qtyMatch ? qtyMatch[1].trim() : itemStr;
        const qtyBadge = qtyMatch ? `× ${qtyMatch[2]}` : "";
        return `
          <li class="order-parsed-item-row">
            <span class="order-parsed-item-name"><span class="order-item-dot" aria-hidden="true">&bull;</span><span>${escapeHtml(itemName)}</span></span>
            ${qtyBadge ? `<span class="order-item-qty-pill">${escapeHtml(qtyBadge)}</span>` : ""}
          </li>
        `;
      })
      .join("");

    const chargesRowsHtml = chargeSegments
      .map((segment) => {
        const colonIndex = segment.indexOf(":");
        if (colonIndex === -1) {
          return `
            <div class="order-charge-row">
              <span class="order-charge-label">${escapeHtml(segment)}</span>
              <span class="order-charge-value"></span>
            </div>
          `;
        }
        const label = segment.slice(0, colonIndex).trim();
        const value = segment.slice(colonIndex + 1).trim();
        const isMapUrl =
          label.toLowerCase() === "map" && /^https?:\/\//i.test(value);
        const isGreenHighlight =
          label.toLowerCase().includes("discount") ||
          value.toUpperCase().includes("FREE") ||
          value.startsWith("-");

        const valueMarkup = isMapUrl
          ? `<a href="${escapeHtml(value)}" target="_blank" rel="noopener" class="order-charge-value is-green order-map-link">Open Map Pin</a>`
          : `<span class="order-charge-value${isGreenHighlight ? " is-green" : ""}">${escapeHtml(value)}</span>`;

        return `
          <div class="order-charge-row">
            <span class="order-charge-label">${escapeHtml(label)}</span>
            ${valueMarkup}
          </div>
        `;
      })
      .join("");

    return `
      <div class="order-items-block">
        <span class="order-section-eyebrow">ITEMS</span>
        <ul class="order-parsed-items-list">${itemsRowsHtml}</ul>
      </div>
      ${
        chargesRowsHtml
          ? `<div class="order-charges-divider" aria-hidden="true"></div><div class="order-charges-list">${chargesRowsHtml}</div>`
          : ""
      }
    `;
  }

  function renderMyOrdersList() {
    syncOrdersModeUI();

    const normalizedOrders = cachedMyOrders
      .map((order) => {
        const orderId = String(order.orderId ?? order.OrderId ?? order.id ?? "").trim();
        let status = String(order.status ?? order.Status ?? order.orderStatus ?? "Order Placed").trim() || "Order Placed";
        if (orderId && locallyCancelledOrderIds.has(orderId)) {
          status = "Cancelled";
        }
        return {
          orderId,
          status,
          items: String(order.items ?? order.Items ?? "—").trim() || "—",
          schedule:
            String(
              order.scheduleLabel ??
                order.ScheduleLabel ??
                order.schedule ??
                order.Schedule ??
                order.slot ??
                order.Slot ??
                "Instant (30 Mins)"
            ).trim() || "Instant (30 Mins)",
          address: String(order.address ?? order.Address ?? currentUser?.address ?? "").trim(),
          mobile: String(order.mobile ?? order.phone ?? order.Mobile ?? currentUser?.mobile ?? "").trim(),
          total: order.total ?? order.Total ?? ""
        };
      })
      .filter((order) => order.orderId);

    const filteredOrders = normalizedOrders.filter((order) => {
      const completed = isCompletedOrCancelledStatus(order.status);
      return ordersViewMode === "completed" ? completed : !completed;
    });

    if (filteredOrders.length === 0) {
      myOrdersList.innerHTML = `
        <div class="track-waiting-box">
          <p>${
            ordersViewMode === "active"
              ? "No active orders right now. Add fresh veggies to place an express order!"
              : "No completed or cancelled orders found yet."
          }</p>
        </div>
        <p class="track-refresh-note">Auto-refreshing every 15 seconds &bull; Last checked ${new Date().toLocaleTimeString()}</p>
      `;
      return;
    }

    myOrdersList.innerHTML =
      filteredOrders
        .map((order) => {
          const statusLower = order.status.toLowerCase();
          const isCancelled = statusLower.includes("cancelled") || statusLower.includes("canceled");
          const isDelivered = statusLower.includes("delivered");
          const stepIndex = getOrderStepIndex(order.status);
          const stageLabel = isCancelled ? "Cancelled" : ORDER_STAGES[stepIndex];
          const canModify = !isCancelled && !isDelivered && stepIndex < 2;
          const totalDisplay =
            order.total !== "" && Number.isFinite(Number(order.total))
              ? formatINR(Number(order.total))
              : order.total
                ? escapeHtml(String(order.total))
                : "—";
          const pillClass = isCancelled ? "cancelled" : isDelivered ? "delivered" : "";

          return `
            <article class="order-card-item" data-order-id="${escapeHtml(order.orderId)}">
              ${!isCancelled && !isDelivered ? renderProgressTrackerHtml(stepIndex) : ""}
              <div class="track-status-card">
                <div class="track-status-top">
                  <h3 class="track-order-title">Order #${escapeHtml(order.orderId)}</h3>
                  <span class="track-status-pill ${pillClass}">${escapeHtml(stageLabel)}</span>
                </div>
                ${renderFormattedOrderDetails(order.items)}
                <div class="order-card-summary">
                  <div class="order-card-total-row">
                    <span>Total</span>
                    <strong>${totalDisplay}</strong>
                  </div>
                  <div class="order-card-schedule-row">
                    <span>Delivery Schedule</span>
                    <strong>${escapeHtml(order.schedule)}</strong>
                  </div>
                </div>
              </div>
              ${
                canModify
                  ? `
                    <div class="order-card-actions">
                      <button
                        type="button"
                        class="btn btn-outline btn-sm"
                        data-action="edit-order"
                        data-order-id="${escapeHtml(order.orderId)}"
                      >Edit Order</button>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        data-action="cancel-order"
                        data-order-id="${escapeHtml(order.orderId)}"
                      >Cancel Order</button>
                    </div>
                  `
                  : ""
              }
            </article>
          `;
        })
        .join("") +
      `<p class="track-refresh-note">Auto-refreshing every 15 seconds &bull; Last checked ${new Date().toLocaleTimeString()}</p>`;
  }

  function startOrdersAutoRefresh() {
    stopOrdersAutoRefresh();
    ordersRefreshInterval = setInterval(() => {
      if (myOrdersModal.hidden || !currentUser) {
        stopOrdersAutoRefresh();
        return;
      }
      fetchMyOrders({ isAutoRefresh: true });
    }, 15000);
  }

  async function fetchMyOrders({ isAutoRefresh = false } = {}) {
    if (!currentUser) return;

    if (!isAutoRefresh) {
      myOrdersList.innerHTML = `
        <div class="catalog-loading track-loading" role="status" aria-live="polite">
          <span class="loading-spinner" aria-hidden="true"></span>
          <p>Loading your orders...</p>
        </div>
      `;
    }

    try {
      const url = `${GOOGLE_SCRIPT_URL}?action=track&mobile=${encodeURIComponent(currentUser.mobile)}`;
      const response = await fetch(url, { method: "GET" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rawText = await response.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error("Invalid orders response");
      }

      const orders = Array.isArray(data)
        ? data
        : Array.isArray(data?.orders)
          ? data.orders
          : Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.value)
              ? data.value
              : data && (data.orderId || data.OrderId)
                ? [data]
                : [];

      cachedMyOrders = orders;
      renderMyOrdersList();
      startOrdersAutoRefresh();
    } catch {
      if (!isAutoRefresh) {
        stopOrdersAutoRefresh();
        myOrdersList.innerHTML = `
          <div class="track-waiting-box">
            <p>Unable to load your orders right now. Please try again shortly.</p>
          </div>
        `;
      }
    }
  }

  function openMyOrdersModal() {
    if (!currentUser) {
      pendingOpenMyOrders = true;
      showToast("Please login or create a profile to view your orders.");
      openAuthModal("login");
      return;
    }
    closeCartDrawer();
    closeCheckoutModal();
    closeAuthModal();
    closeProfileModal();
    ordersViewMode = "active";
    syncOrdersModeUI();
    myOrdersModal.hidden = false;
    syncOverlayVisibility();
    fetchMyOrders();
  }

  function closeMyOrdersModal() {
    myOrdersModal.hidden = true;
    stopOrdersAutoRefresh();
    syncOverlayVisibility();
  }

  function parseOrderItemsIntoCart(itemsString) {
    const parsedItems = [];
    const chunks = String(itemsString || "")
      .split(/[,|\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    chunks.forEach((chunk) => {
      const match = chunk.match(/^(.+?)\s*\(([^)]+)\)\s*[x×]\s*(\d+)$/i);
      if (!match) return;
      const itemName = match[1].trim().toLowerCase();
      const weightStr = match[2].trim();
      const qty = Math.max(1, parseInt(match[3], 10) || 1);

      const product = products.find((p) => p.name.toLowerCase() === itemName);
      if (!product || !product.inStock) return;

      if (product.isWeight) {
        const grams = Math.max(100, parseGramsFromUnit(weightStr));
        const weightLabel = formatWeightLabel(grams);
        const unitPrice = Math.round(product.pricePerGram * grams);
        parsedItems.push({
          id: product.id,
          weight: weightLabel,
          qty,
          unitPrice,
          packingPerPack: product.packingPerPack,
          grams
        });
      } else {
        parsedItems.push({
          id: product.id,
          weight: product.unit,
          qty,
          unitPrice: Math.round(product.basePrice),
          packingPerPack: product.packingPerPack
        });
      }
    });

    return parsedItems;
  }

  function startEditingOrder(orderId) {
    const order = cachedMyOrders.find(
      (o) => String(o.orderId ?? o.OrderId ?? o.id ?? "").trim() === orderId
    );
    if (!order) return;

    const itemsStr = String(order.items ?? order.Items ?? "").trim();
    const parsedItems = parseOrderItemsIntoCart(itemsStr);
    const previousCart = editingOrder ? editingOrder.previousCart : [...cart];

    saveEditingOrder({
      orderId,
      address: String(order.address ?? order.Address ?? currentUser?.address ?? "").trim(),
      mobile: String(order.mobile ?? order.phone ?? order.Mobile ?? currentUser?.mobile ?? "").trim(),
      previousCart
    });

    if (parsedItems.length > 0) {
      cart = parsedItems;
    } else {
      cart = [];
      showToast(`Editing Order #${orderId} — add updated items to your cart.`);
    }

    saveCart();
    renderCart();
    renderProducts();
    closeMyOrdersModal();
    openCartDrawer();
  }

  function cancelEditingOrder() {
    if (!editingOrder) return;
    const restoredCart = Array.isArray(editingOrder.previousCart) ? editingOrder.previousCart : [];
    saveEditingOrder(null);
    cart = restoredCart;
    reconcileCartWithProducts();
    saveCart();
    renderCart();
    renderProducts();
    showToast("Order edit cancelled.");
  }

  async function handleCancelOrder(orderId) {
    if (!currentUser || !orderId) return;
    if (!window.confirm("Are you sure you want to cancel this order?")) return;

    const cancelMessage = [
      "*Order Cancellation - Lakhdatar Freshcut Veggies*",
      `*Order ID:* ${orderId}`,
      `Name: ${currentUser.name}`,
      `Mobile: ${currentUser.mobile}`,
      "Status: Cancelled by Customer"
    ].join("\n");
    const waCancelUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(cancelMessage)}`;

    locallyCancelledOrderIds.add(orderId);
    if (editingOrder && editingOrder.orderId === orderId) {
      saveEditingOrder(null);
      useRewardWallet = false;
      selectedRewardAmount = null;
      appliedCoupon = null;
      couponDraftCode = "";
      couponErrorMsg = "";
      syncAllCouponUIs();
      cart = [];
      saveCart();
      renderCart();
      renderProducts();
    }
    renderMyOrdersList();

    try {
      await fetch(GOOGLE_SCRIPT_URL, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          action: "cancelOrder",
          orderId,
          mobile: currentUser.mobile
        })
      });
    } catch {
      // Proceed with local update & WhatsApp notification
    }

    window.open(waCancelUrl, "_blank", "noopener");
    showToast(`Order #${orderId} cancelled.`);
    fetchMyOrders({ isAutoRefresh: true });
  }

  // Auth & Customer Profile Helpers
  function getProfileInitials(name) {
    const words = String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
    }
    if (words.length === 1) {
      return words[0].slice(0, 2).toUpperCase();
    }
    return "LF";
  }

  function renderAvatarPreview(imgEl, initialsEl, photoUrl, name, removeBtnEl = null) {
    if (!imgEl || !initialsEl) return;
    initialsEl.textContent = getProfileInitials(name);
    const cleanPhoto = String(photoUrl || "").trim();
    if (cleanPhoto) {
      imgEl.onerror = () => {
        imgEl.hidden = true;
        imgEl.removeAttribute("src");
        initialsEl.hidden = false;
        if (removeBtnEl) removeBtnEl.hidden = true;
      };
      imgEl.src = cleanPhoto;
      imgEl.hidden = false;
      initialsEl.hidden = true;
      if (removeBtnEl) removeBtnEl.hidden = false;
    } else {
      imgEl.hidden = true;
      imgEl.removeAttribute("src");
      initialsEl.hidden = false;
      if (removeBtnEl) removeBtnEl.hidden = true;
    }
  }

  function compressProfilePhotoFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !String(file.type || "").startsWith("image/")) {
        reject(new Error("Please select a valid image file."));
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const width = img.naturalWidth || img.width;
          const height = img.naturalHeight || img.height;
          if (!width || !height) {
            throw new Error("Could not read image dimensions.");
          }
          const side = Math.min(width, height);
          const sx = Math.max(0, (width - side) / 2);
          const sy = Math.max(0, (height - side) / 2);
          const canvas = document.createElement("canvas");
          canvas.width = 120;
          canvas.height = 120;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            throw new Error("Canvas image processing is unavailable.");
          }
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, 120, 120);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, 120, 120);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.65);
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Could not load the selected image."));
      };
      img.src = objectUrl;
    });
  }

  function getSelectedRadioValue(radioName) {
    const checked = document.querySelector(`input[name="${radioName}"]:checked`);
    return checked ? String(checked.value).trim() : "";
  }

  function setSelectedRadioValue(radioName, value) {
    const target = String(value || "").trim().toLowerCase();
    document.querySelectorAll(`input[name="${radioName}"]`).forEach((input) => {
      input.checked = target !== "" && input.value.trim().toLowerCase() === target;
    });
  }

  function joinAddressLines(line1, line2, line3) {
    return [line1, line2, line3]
      .map((part) => String(part || "").trim())
      .filter(Boolean)
      .join("\n");
  }

  function splitAddressToLines(address) {
    const raw = String(address || "").trim();
    if (!raw) return ["", "", ""];
    if (raw.includes("\n")) {
      const lines = raw
        .split(/\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean);
      if (lines.length <= 3) {
        return [lines[0] || "", lines[1] || "", lines[2] || ""];
      }
      return [lines[0], lines[1], lines.slice(2).join(", ")];
    }
    const parts = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length <= 1) return [raw, "", ""];
    if (parts.length === 2) return [parts[0], "", parts[1]];
    if (parts.length === 3) return [parts[0], parts[1], parts[2]];
    return [
      parts.slice(0, Math.max(1, parts.length - 2)).join(", "),
      parts[parts.length - 2] || "",
      parts[parts.length - 1] || ""
    ];
  }

  function isValidOptionalEmail(email) {
    const trimmed = String(email || "").trim();
    if (!trimmed) return true;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
  }

  function switchAuthTab(tabName) {
    authTabs.forEach((tab) => {
      const active = tab.dataset.authTab === tabName;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    loginForm.hidden = tabName !== "login";
    registerForm.hidden = tabName !== "register";
    clearAuthErrors();
  }

  function clearAuthErrors() {
    loginMobileError.textContent = "";
    loginPinError.textContent = "";
    loginFormError.textContent = "";
    regNameError.textContent = "";
    regMobileError.textContent = "";
    if (regEmailError) regEmailError.textContent = "";
    regPinError.textContent = "";
    regAddressError.textContent = "";
    if (regPhotoError) regPhotoError.textContent = "";
    [
      loginMobileInput,
      loginPinInput,
      regNameInput,
      regMobileInput,
      regEmailInput,
      regPinInput,
      regAddrLine1Input,
      regAddrLine2Input,
      regAddrLine3Input
    ].forEach((el) => el && el.classList.remove("invalid"));
  }

  function openAuthModal(defaultTab = "login") {
    closeCartDrawer();
    closeCheckoutModal();
    closeMyOrdersModal();
    closeProfileModal();
    switchAuthTab(defaultTab);
    renderAvatarPreview(
      regPhotoPreviewImg,
      regPhotoPreviewInitials,
      regDraftPhotoDataUrl,
      regNameInput.value || "Lakhdatar",
      regRemovePhotoBtn
    );
    authModal.hidden = false;
    syncOverlayVisibility();
    if (defaultTab === "login") {
      loginMobileInput.focus();
    } else {
      regNameInput.focus();
    }
  }

  function closeAuthModal() {
    authModal.hidden = true;
    clearAuthErrors();
    syncOverlayVisibility();
  }

  function renderProfileInfo() {
    if (!currentUser) return;
    renderAvatarPreview(
      profileDisplayAvatarImg,
      profileDisplayInitials,
      currentUser.photo,
      currentUser.name
    );
    profileDisplayName.textContent = currentUser.name;
    profileDisplayMobile.textContent = `+91 ${currentUser.mobile}`;

    const cleanEmail = String(currentUser.email || "").trim();
    const cleanGender = String(currentUser.gender || "").trim();
    if (profileDisplayEmail) {
      profileDisplayEmail.textContent = cleanEmail ? `✉ ${cleanEmail}` : "";
      profileDisplayEmail.hidden = !cleanEmail;
    }
    if (profileDisplayGender) {
      profileDisplayGender.textContent = cleanGender ? `👤 ${cleanGender}` : "";
      profileDisplayGender.hidden = !cleanGender;
    }
    if (profileMetaPills) {
      profileMetaPills.hidden = !cleanEmail && !cleanGender;
    }

    profileDisplayAddress.textContent = currentUser.address;
    if (editProfileForm.hidden) {
      editProfileName.value = currentUser.name;
      if (editProfileEmail) editProfileEmail.value = cleanEmail;
      setSelectedRadioValue("editGender", cleanGender);
      if (editProfilePin) editProfilePin.value = "";
      const [line1, line2, line3] = splitAddressToLines(currentUser.address);
      if (editAddrLine1Input) editAddrLine1Input.value = line1;
      if (editAddrLine2Input) editAddrLine2Input.value = line2;
      if (editAddrLine3Input) editAddrLine3Input.value = line3;
      editDraftPhotoDataUrl = String(currentUser.photo || "").trim();
      renderAvatarPreview(
        editPhotoPreviewImg,
        editPhotoPreviewInitials,
        editDraftPhotoDataUrl,
        currentUser.name,
        editRemovePhotoBtn
      );
    }

    const rewardBalance = Math.max(0, Math.round(Number(currentUser.rewardBalance) || 0));
    const totalReferrals = Math.max(0, Math.round(Number(currentUser.totalReferrals) || 0));
    const totalRewardUsed = Math.max(0, Math.round(Number(currentUser.totalRewardUsed) || 0));
    const refCode = String(currentUser.referralCode || "").trim().toUpperCase();

    if (walletAvailableBalanceEl) walletAvailableBalanceEl.textContent = formatINR(rewardBalance);
    if (walletTotalReferralsEl) walletTotalReferralsEl.textContent = String(totalReferrals);
    if (walletTotalUsedEl) walletTotalUsedEl.textContent = `Used: ${formatINR(totalRewardUsed)}`;
    if (profileReferralCodeEl) profileReferralCodeEl.textContent = refCode || "Creating...";
    if (copyReferralCodeBtn) copyReferralCodeBtn.disabled = !refCode;
    if (shareReferralWaLink) {
      if (refCode) {
        const shareText = `Freshly cut, RO triple-washed veggies delivered to your door by Lakhdatar Freshcut Veggies! Order here: https://lakhdatarsolutionscom.github.io/lakhdatar-freshcut-veggies/?ref=${refCode} and use my referral code ${refCode} at checkout to get ₹10 OFF on your 1st order!`;
        shareReferralWaLink.href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
        shareReferralWaLink.style.pointerEvents = "";
        shareReferralWaLink.style.opacity = "";
      } else {
        shareReferralWaLink.href = "#";
        shareReferralWaLink.style.pointerEvents = "none";
        shareReferralWaLink.style.opacity = "0.55";
      }
    }

    syncAllLocationUIs();
  }

  function clearEditProfileErrors() {
    editNameError.textContent = "";
    if (editEmailError) editEmailError.textContent = "";
    if (editPinError) editPinError.textContent = "";
    editAddressError.textContent = "";
    if (editPhotoError) editPhotoError.textContent = "";
    [
      editProfileName,
      editProfileEmail,
      editProfilePin,
      editAddrLine1Input,
      editAddrLine2Input,
      editAddrLine3Input
    ].forEach((el) => el && el.classList.remove("invalid"));
  }

  function toggleEditProfileForm(showEdit) {
    editProfileForm.hidden = !showEdit;
    profileAddressView.hidden = showEdit;
    toggleEditProfileBtn.hidden = showEdit;
    clearEditProfileErrors();
    if (showEdit && currentUser) {
      editProfileName.value = currentUser.name;
      if (editProfileEmail) editProfileEmail.value = String(currentUser.email || "").trim();
      setSelectedRadioValue("editGender", currentUser.gender || "");
      if (editProfilePin) editProfilePin.value = "";
      const [line1, line2, line3] = splitAddressToLines(currentUser.address);
      if (editAddrLine1Input) editAddrLine1Input.value = line1;
      if (editAddrLine2Input) editAddrLine2Input.value = line2;
      if (editAddrLine3Input) editAddrLine3Input.value = line3;
      editDraftPhotoDataUrl = String(currentUser.photo || "").trim();
      if (editPhotoInput) editPhotoInput.value = "";
      renderAvatarPreview(
        editPhotoPreviewImg,
        editPhotoPreviewInitials,
        editDraftPhotoDataUrl,
        currentUser.name,
        editRemovePhotoBtn
      );
      editProfileName.focus();
    }
  }

  function openProfileModal() {
    if (!currentUser) {
      openAuthModal("login");
      return;
    }
    closeCartDrawer();
    closeCheckoutModal();
    closeMyOrdersModal();
    closeAuthModal();
    renderProfileInfo();
    toggleEditProfileForm(false);
    syncAllLocationUIs();
    profileModal.hidden = false;
    syncOverlayVisibility();
    refreshCurrentUserProfile();
  }

  function closeProfileModal() {
    profileModal.hidden = true;
    toggleEditProfileForm(false);
    syncOverlayVisibility();
  }

  // Form Validation & WhatsApp Message Builder
  function clearFieldErrors() {
    nameError.textContent = "";
    mobileError.textContent = "";
    addressError.textContent = "";
    checkoutPinError.textContent = "";
    customerNameInput.classList.remove("invalid");
    customerMobileInput.classList.remove("invalid");
    deliveryAddressInput.classList.remove("invalid");
    checkoutPinInput.classList.remove("invalid");
  }

  function normalizeIndianMobile(raw) {
    const digits = raw.replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) {
      return digits.slice(2);
    }
    if (digits.length === 11 && digits.startsWith("0")) {
      return digits.slice(1);
    }
    return digits;
  }

  function generateOrderId() {
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    return `LFV-${randomNum}`;
  }

  function formatItemsList() {
    const {
      totalPackingCharge,
      packedItemCount,
      distanceKm,
      deliveryFee,
      deliveryMode,
      fastDeliveryFee,
      freeDeliveryByCoupon,
      discountAmount,
      appliedCouponCode,
      rewardUsed
    } = getCartTotals();
    const itemEntries = cart
      .map((item) => {
        const product = getProductById(item.id);
        if (!product) return "";
        return `${product.name} (${item.weight}) x ${item.qty}`;
      })
      .filter(Boolean)
      .join(", ");

    const distanceText = distanceKm !== null ? `${distanceKm.toFixed(1)} km` : "Standard Zone";
    const packingLabel = formatPackingSummaryLabel(totalPackingCharge, packedItemCount, "x");
    const deliveryText =
      deliveryFee === 0
        ? freeDeliveryByCoupon && appliedCouponCode
          ? `FREE (Coupon: ${appliedCouponCode})`
          : "FREE"
        : formatINR(deliveryFee);
    const fastFeePart =
      deliveryMode === "fast" && fastDeliveryFee > 0
        ? ` | Fast Delivery Fee: ${formatINR(fastDeliveryFee)}`
        : " | Fast Delivery Fee: ₹0 (Scheduled Pre-Order)";
    const couponPart =
      discountAmount > 0 && appliedCouponCode
        ? ` | Coupon Discount (${appliedCouponCode}): - ${formatINR(discountAmount)}`
        : "";
    const rewardPart =
      rewardUsed > 0 ? ` | Referral Reward Used: -₹${rewardUsed}` : "";
    const hasCoords = deliveryLocation.lat !== null && deliveryLocation.lng !== null;
    const mapsPart = hasCoords
      ? ` | Map: https://maps.google.com/?q=${deliveryLocation.lat},${deliveryLocation.lng}`
      : "";

    return `${itemEntries} | Distance: ${distanceText} | ${packingLabel}: ${formatINR(totalPackingCharge)} | Delivery Fee: ${deliveryText}${fastFeePart}${couponPart}${rewardPart}${mapsPart}`;
  }

  function buildWhatsAppOrderUrl(customer, orderId, isEdit = false, scheduleInfo = getSelectedScheduleDetails()) {
    const {
      packedItemCount,
      subtotal,
      totalPackingCharge,
      distanceKm,
      distanceCharge,
      deliveryFee,
      deliveryMode,
      fastDeliveryFee,
      freeDeliveryByCoupon,
      discountAmount,
      appliedCouponCode,
      rewardUsed,
      total
    } = getCartTotals();
    const heading = isEdit
      ? "*Updated Order - Lakhdatar Freshcut Veggies*"
      : "*New Order - Lakhdatar Freshcut Veggies*";
    const lines = [
      heading,
      `*Order ID:* ${orderId}`,
      "--------------------------------",
      "*Order Items:*"
    ];

    cart.forEach((item, index) => {
      const product = getProductById(item.id);
      if (!product) return;
      const unitPrice = getCartItemUnitPrice(item, product);
      const lineTotal = unitPrice * item.qty;
      lines.push(
        `${index + 1}. ${product.name} (${item.weight}) x ${item.qty} = ${formatINR(lineTotal)}`
      );
    });

    lines.push("--------------------------------");
    lines.push(`Item Subtotal: ${formatINR(subtotal)}`);
    const packingLabel = formatPackingSummaryLabel(totalPackingCharge, packedItemCount, "x");
    lines.push(`${packingLabel}: ${formatINR(totalPackingCharge)}`);
    if (distanceKm !== null) {
      lines.push(`Distance: ${distanceKm.toFixed(1)} km`);
    }
    const waDeliveryText =
      deliveryFee === 0
        ? freeDeliveryByCoupon && appliedCouponCode
          ? `FREE (Coupon: ${appliedCouponCode})`
          : `FREE (Saved ${formatINR(distanceCharge)})`
        : distanceKm !== null
          ? `${formatINR(distanceCharge)} (${distanceKm.toFixed(1)} km @ ₹${RATE_PER_KM}/km)`
          : formatINR(distanceCharge);
    lines.push(`Delivery Fee: ${waDeliveryText}`);
    lines.push(
      deliveryMode === "fast" && fastDeliveryFee > 0
        ? `Fast Delivery Fee (30 Mins): ${formatINR(fastDeliveryFee)}`
        : "Fast Delivery Fee: ₹0 (Scheduled Pre-Order)"
    );
    if (discountAmount > 0 && appliedCouponCode) {
      lines.push(`Coupon Discount (${appliedCouponCode}): - ${formatINR(discountAmount)}`);
    }
    if (rewardUsed > 0) {
      lines.push(`Referral Reward Used: -₹${rewardUsed}`);
    }
    lines.push(`*Grand Total: ${formatINR(total)}*`);
    lines.push("--------------------------------");
    lines.push("*Customer Details:*");
    lines.push(`Name: ${customer.name}`);
    lines.push(`Mobile: ${customer.mobile}`);
    lines.push(`Address: ${customer.address}`);
    if (deliveryLocation.lat !== null && deliveryLocation.lng !== null) {
      lines.push(`Google Maps Pin: https://maps.google.com/?q=${deliveryLocation.lat},${deliveryLocation.lng}`);
    }
    lines.push(`*Delivery Schedule:* ${scheduleInfo.scheduleLabel} (${scheduleInfo.scheduleDate})`);

    const encodedMessage = encodeURIComponent(lines.join("\n"));
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodedMessage}`;
  }

  function handleImageError(event) {
    const target = event.target;
    if (!target || target.tagName !== "IMG") return;

    const currentSrc = target.getAttribute("src") || target.src || "";
    if (currentSrc.startsWith("data:image/svg+xml")) return;

    const fileId = target.dataset.driveId || extractDriveFileId(currentSrc);
    if (fileId && !target.dataset.thumbFallbackTried) {
      target.dataset.thumbFallbackTried = "1";
      target.referrerPolicy = "no-referrer";
      target.src = `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`;
      return;
    }

    if (target === heroBannerImg && !target.dataset.bannerDefaultTried) {
      target.dataset.bannerDefaultTried = "1";
      target.referrerPolicy = "no-referrer";
      const fallbackId = extractDriveFileId(FALLBACK_BANNER_IMAGE);
      if (fallbackId && !currentSrc.includes(fallbackId)) {
        target.src = FALLBACK_BANNER_IMAGE;
        return;
      }
    }

    if (!target.dataset.fallbackApplied) {
      target.dataset.fallbackApplied = "1";
      target.src = FALLBACK_VEGGIE_IMAGE;
    }
  }

  function recoverPreloadBrokenImages() {
    document.querySelectorAll("img").forEach((img) => {
      if (img.complete && img.naturalWidth === 0) {
        handleImageError({ target: img });
      }
    });
  }

  // Event Listeners
  document.addEventListener("error", handleImageError, true);

  productGrid.addEventListener("input", (event) => {
    const target = event.target;
    if (target.dataset.action !== "custom-weight-input") return;

    const id = target.dataset.id;
    const product = getProductById(id);
    const selection = cardSelections[id];
    if (!product || !selection || !product.isWeight) return;

    const raw = Number(target.value);
    selection.grams = Number.isFinite(raw) && raw >= 100 ? Math.round(raw) : 100;
    updateCardLiveUI(id);
  });

  function clampCustomWeightInput(target) {
    if (!target || target.dataset?.action !== "custom-weight-input") return;
    const id = target.dataset.id;
    const selection = cardSelections[id];
    if (!selection) return;

    const raw = Number(target.value);
    const clamped = Number.isFinite(raw) && raw >= 100 ? Math.round(raw) : 100;
    selection.grams = clamped;
    target.value = String(clamped);
    updateCardLiveUI(id);
  }

  productGrid.addEventListener("change", (event) => {
    clampCustomWeightInput(event.target);
  });

  productGrid.addEventListener(
    "blur",
    (event) => {
      clampCustomWeightInput(event.target);
    },
    true
  );

  productGrid.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-action]");
    if (!btn) return;

    const action = btn.dataset.action;
    if (action === "retry-load-products") {
      fetchProducts();
      return;
    }

    const id = btn.dataset.id;
    const product = getProductById(id);
    const selection = cardSelections[id];
    if (!product || !selection || !product.inStock) return;

    if (action === "select-preset-weight") {
      const grams = Number(btn.dataset.grams);
      if (Number.isFinite(grams) && grams >= 100) {
        selection.grams = grams;
        const inputEl = productGrid.querySelector(
          `input[data-action="custom-weight-input"][data-id="${CSS.escape(id)}"]`
        );
        if (inputEl) inputEl.value = String(grams);
        updateCardLiveUI(id);
      }
    } else if (action === "card-qty-inc") {
      selection.qty = Math.min(20, selection.qty + 1);
      updateCardLiveUI(id);
    } else if (action === "card-qty-dec") {
      selection.qty = Math.max(1, selection.qty - 1);
      updateCardLiveUI(id);
    } else if (action === "add-to-cart") {
      if (product.isWeight) {
        const inputEl = productGrid.querySelector(
          `input[data-action="custom-weight-input"][data-id="${CSS.escape(id)}"]`
        );
        if (inputEl) clampCustomWeightInput(inputEl);
        const weightLabel = formatWeightLabel(selection.grams);
        const unitPrice = getCardUnitPrice(product, selection);
        addToCart(id, weightLabel, selection.qty, unitPrice, selection.grams);
      } else {
        const unitPrice = getCardUnitPrice(product, selection);
        addToCart(id, product.unit, selection.qty, unitPrice, null);
      }
      selection.qty = 1;
      renderProducts();
    }
  });

  cartItemsContainer.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-action]");
    if (!btn) return;

    const { action, id, weight } = btn.dataset;
    if (action === "cart-qty-inc") {
      updateCartItemQty(id, weight, 1);
    } else if (action === "cart-qty-dec") {
      updateCartItemQty(id, weight, -1);
    } else if (action === "remove-cart-item") {
      removeCartItem(id, weight);
    }
  });

  document.addEventListener("click", (event) => {
    const tab = event.target.closest(".cat-tab");
    if (tab) {
      activeCategory = tab.dataset.category || "All";
      syncCategoryUI();
      renderProducts();
      return;
    }

    const navLink = event.target.closest(".nav-cat-link");
    if (navLink) {
      activeCategory = navLink.dataset.category || "All";
      syncCategoryUI();
      renderProducts();
    }
  });

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    clearSearchBtn.hidden = searchQuery.length === 0;
    renderProducts();
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    searchQuery = "";
    clearSearchBtn.hidden = true;
    renderProducts();
    searchInput.focus();
  });

  resetFiltersBtn.addEventListener("click", () => {
    activeCategory = "All";
    searchQuery = "";
    searchInput.value = "";
    clearSearchBtn.hidden = true;
    syncCategoryUI();
    renderProducts();
  });

  cartToggleBtn.addEventListener("click", openCartDrawer);
  closeCartBtn.addEventListener("click", closeCartDrawer);
  cancelEditOrderBtn.addEventListener("click", cancelEditingOrder);
  openCheckoutBtn.addEventListener("click", openCheckoutModal);
  closeCheckoutBtn.addEventListener("click", closeCheckoutModal);
  myOrdersBtn.addEventListener("click", openMyOrdersModal);
  closeMyOrdersBtn.addEventListener("click", closeMyOrdersModal);
  trackLiveOrderBtn.addEventListener("click", () => openMyOrdersModal());

  toggleOrdersModeBtn.addEventListener("click", () => {
    ordersViewMode = ordersViewMode === "active" ? "completed" : "active";
    renderMyOrdersList();
  });

  myOrdersList.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const orderId = btn.dataset.orderId;
    if (!orderId) return;

    if (action === "edit-order") {
      startEditingOrder(orderId);
    } else if (action === "cancel-order") {
      handleCancelOrder(orderId);
    }
  });

  authNavBtn.addEventListener("click", () => {
    if (currentUser) {
      openProfileModal();
    } else {
      pendingOpenMyOrders = false;
      openAuthModal("login");
    }
  });
  closeAuthBtn.addEventListener("click", () => {
    pendingOpenMyOrders = false;
    closeAuthModal();
  });
  closeProfileBtn.addEventListener("click", closeProfileModal);

  authTabs.forEach((tab) => {
    tab.addEventListener("click", () => switchAuthTab(tab.dataset.authTab));
  });

  function getLocationErrorElement(context) {
    if (context === "register") return regLocationError;
    if (context === "editProfile") return editLocationError;
    return checkoutLocationError;
  }

  function clearLocationErrors() {
    [checkoutLocationError, regLocationError, editLocationError].forEach((el) => {
      if (el) el.textContent = "";
    });
  }

  document.addEventListener("click", (event) => {
    const btn = event.target.closest('[data-action="detect-location"]');
    if (!btn) return;

    const context = btn.dataset.context || "checkout";
    const errEl = getLocationErrorElement(context);
    clearLocationErrors();

    if (!("geolocation" in navigator)) {
      if (errEl) errEl.textContent = "GPS not supported. Please select approx. distance below.";
      return;
    }

    const originalLabel = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Detecting GPS location...";

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));

        btn.textContent = "Calculating road distance...";
        const distanceKm = await calculateRoadDistanceKm(lat, lng);

        deliveryLocation = { lat, lng, distanceKm, source: "gps" };
        if (currentUser) {
          saveUserProfileLocal({ ...currentUser, lat, lng, distanceKm });
        }

        syncAllLocationUIs();
        renderCart();
        if (!checkoutModal.hidden) {
          renderCheckoutSummary();
        }

        btn.disabled = false;
        btn.innerHTML = originalLabel;
        if (distanceKm > MAX_DELIVERY_KM) {
          showToast(`Outside ${MAX_DELIVERY_KM} km radius (${distanceKm.toFixed(1)} km away)`);
        } else {
          showToast(`Delivery available • ${distanceKm.toFixed(1)} km from kitchen`);
        }
      },
      (err) => {
        btn.disabled = false;
        btn.innerHTML = originalLabel;
        let msg = "Could not detect GPS. Please select approx. distance below.";
        if (err.code === err.PERMISSION_DENIED) {
          msg = "Location permission denied. Please select approx. distance below.";
        }
        if (errEl) errEl.textContent = msg;
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0
      }
    );
  });

  document.addEventListener("change", (event) => {
    const select = event.target.closest('[data-action="approx-distance"]');
    if (!select) return;

    clearLocationErrors();
    const val = Number(select.value);
    if (!Number.isFinite(val) || val <= 0) {
      deliveryLocation = { lat: null, lng: null, distanceKm: null, source: "" };
      if (currentUser) {
        saveUserProfileLocal({ ...currentUser, lat: null, lng: null, distanceKm: null });
      }
    } else {
      deliveryLocation = { lat: null, lng: null, distanceKm: val, source: "manual" };
      if (currentUser) {
        saveUserProfileLocal({ ...currentUser, lat: null, lng: null, distanceKm: val });
      }
    }

    syncAllLocationUIs();
    renderCart();
    if (!checkoutModal.hidden) {
      renderCheckoutSummary();
    }
  });

  saveProfileOnCheckout.addEventListener("change", syncCheckoutPinVisibility);

  overlay.addEventListener("click", () => {
    pendingOpenMyOrders = false;
    closeCartDrawer();
    closeCheckoutModal();
    closeMyOrdersModal();
    closeAuthModal();
    closeProfileModal();
    closeInstallGuideModal();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      pendingOpenMyOrders = false;
      closeCartDrawer();
      closeCheckoutModal();
      closeMyOrdersModal();
      closeAuthModal();
      closeProfileModal();
      closeInstallGuideModal();
    }
  });

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearAuthErrors();

    const mobile = normalizeIndianMobile(loginMobileInput.value.trim());
    const pin = loginPinInput.value.trim();

    let valid = true;
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      loginMobileError.textContent = "Enter a valid 10-digit Indian mobile number.";
      loginMobileInput.classList.add("invalid");
      valid = false;
    }
    if (!/^\d{4}$/.test(pin)) {
      loginPinError.textContent = "Enter your 4-digit numeric PIN.";
      loginPinInput.classList.add("invalid");
      valid = false;
    }
    if (!valid) return;

    loginSubmitBtn.disabled = true;
    loginSubmitBtn.textContent = "Logging in...";

    try {
      const url = `${GOOGLE_SCRIPT_URL}?action=login&mobile=${encodeURIComponent(mobile)}&pin=${encodeURIComponent(pin)}`;
      const response = await fetch(url, { method: "GET" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rawText = await response.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error("Invalid login response");
      }

      const profileData = data?.profile || data?.user || data;
      const profileName = String(profileData?.name ?? profileData?.Name ?? "").trim();
      const profileAddress = String(profileData?.address ?? profileData?.Address ?? "").trim();

      if (!data || data.success === false || data.found === false || data.error || !profileName) {
        loginFormError.textContent =
          data?.error || data?.message || "Invalid mobile number or PIN. Please try again or create a profile.";
        return;
      }

      const parsedLat = Number(profileData?.lat ?? profileData?.Lat);
      const parsedLng = Number(profileData?.lng ?? profileData?.Lng);
      saveUserProfileLocal({
        name: profileName,
        mobile: String(profileData?.mobile ?? profileData?.Mobile ?? mobile).trim(),
        address: profileAddress,
        email: String(profileData?.email ?? profileData?.Email ?? "").trim(),
        gender: String(profileData?.gender ?? profileData?.Gender ?? "").trim(),
        photo: String(profileData?.photo ?? profileData?.Photo ?? "").trim(),
        pin,
        lat: Number.isFinite(parsedLat) && parsedLat !== 0 ? parsedLat : null,
        lng: Number.isFinite(parsedLng) && parsedLng !== 0 ? parsedLng : null,
        referralCode: String(profileData?.referralCode ?? profileData?.ReferralCode ?? "")
          .trim()
          .toUpperCase(),
        referredBy: String(profileData?.referredBy ?? profileData?.ReferredBy ?? "")
          .trim()
          .toUpperCase(),
        rewardBalance: Math.max(
          0,
          Math.round(Number(profileData?.rewardBalance ?? profileData?.RewardBalance ?? 0) || 0)
        ),
        totalReferrals: Math.max(
          0,
          Math.round(Number(profileData?.totalReferrals ?? profileData?.TotalReferrals ?? 0) || 0)
        ),
        totalRewardUsed: Math.max(
          0,
          Math.round(Number(profileData?.totalRewardUsed ?? profileData?.TotalRewardUsed ?? 0) || 0)
        )
      });
      ensureUserLocationDistance();
      refreshCurrentUserProfile();
      loginForm.reset();
      const shouldOpenOrders = pendingOpenMyOrders;
      pendingOpenMyOrders = false;
      closeAuthModal();
      showToast(`Welcome back, ${profileName.split(/\s+/)[0]}!`);
      if (shouldOpenOrders) {
        openMyOrdersModal();
      }
    } catch {
      loginFormError.textContent = "Could not verify login right now. Please check your details or try again.";
    } finally {
      loginSubmitBtn.disabled = false;
      loginSubmitBtn.textContent = "Login to My Account";
    }
  });

  if (regPhotoInput) {
    regPhotoInput.addEventListener("change", async () => {
      if (regPhotoError) regPhotoError.textContent = "";
      const file = regPhotoInput.files?.[0];
      if (!file) return;
      try {
        regDraftPhotoDataUrl = await compressProfilePhotoFile(file);
        renderAvatarPreview(
          regPhotoPreviewImg,
          regPhotoPreviewInitials,
          regDraftPhotoDataUrl,
          regNameInput.value || "Lakhdatar",
          regRemovePhotoBtn
        );
      } catch (err) {
        if (regPhotoError) {
          regPhotoError.textContent = err?.message || "Could not process selected photo.";
        }
      }
    });
  }

  if (regRemovePhotoBtn) {
    regRemovePhotoBtn.addEventListener("click", () => {
      regDraftPhotoDataUrl = "";
      if (regPhotoInput) regPhotoInput.value = "";
      if (regPhotoError) regPhotoError.textContent = "";
      renderAvatarPreview(
        regPhotoPreviewImg,
        regPhotoPreviewInitials,
        "",
        regNameInput.value || "Lakhdatar",
        regRemovePhotoBtn
      );
    });
  }

  regNameInput.addEventListener("input", () => {
    if (!regDraftPhotoDataUrl) {
      renderAvatarPreview(
        regPhotoPreviewImg,
        regPhotoPreviewInitials,
        "",
        regNameInput.value || "Lakhdatar",
        regRemovePhotoBtn
      );
    }
  });

  if (editPhotoInput) {
    editPhotoInput.addEventListener("change", async () => {
      if (editPhotoError) editPhotoError.textContent = "";
      const file = editPhotoInput.files?.[0];
      if (!file) return;
      try {
        editDraftPhotoDataUrl = await compressProfilePhotoFile(file);
        renderAvatarPreview(
          editPhotoPreviewImg,
          editPhotoPreviewInitials,
          editDraftPhotoDataUrl,
          editProfileName.value || currentUser?.name || "Lakhdatar",
          editRemovePhotoBtn
        );
      } catch (err) {
        if (editPhotoError) {
          editPhotoError.textContent = err?.message || "Could not process selected photo.";
        }
      }
    });
  }

  if (editRemovePhotoBtn) {
    editRemovePhotoBtn.addEventListener("click", () => {
      editDraftPhotoDataUrl = "";
      if (editPhotoInput) editPhotoInput.value = "";
      if (editPhotoError) editPhotoError.textContent = "";
      renderAvatarPreview(
        editPhotoPreviewImg,
        editPhotoPreviewInitials,
        "",
        editProfileName.value || currentUser?.name || "Lakhdatar",
        editRemovePhotoBtn
      );
    });
  }

  editProfileName.addEventListener("input", () => {
    if (!editDraftPhotoDataUrl) {
      renderAvatarPreview(
        editPhotoPreviewImg,
        editPhotoPreviewInitials,
        "",
        editProfileName.value || currentUser?.name || "Lakhdatar",
        editRemovePhotoBtn
      );
    }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearAuthErrors();

    const name = regNameInput.value.trim();
    const mobile = normalizeIndianMobile(regMobileInput.value.trim());
    const email = regEmailInput ? regEmailInput.value.trim() : "";
    const gender = getSelectedRadioValue("regGender");
    const pin = regPinInput.value.trim();
    const addrLine1 = regAddrLine1Input ? regAddrLine1Input.value.trim() : "";
    const addrLine2 = regAddrLine2Input ? regAddrLine2Input.value.trim() : "";
    const addrLine3 = regAddrLine3Input ? regAddrLine3Input.value.trim() : "";
    const address = joinAddressLines(addrLine1, addrLine2, addrLine3);
    const photo = regDraftPhotoDataUrl;

    let valid = true;
    if (name.length < 2) {
      regNameError.textContent = "Please enter your full name.";
      regNameInput.classList.add("invalid");
      valid = false;
    }
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      regMobileError.textContent = "Enter a valid 10-digit Indian mobile number.";
      regMobileInput.classList.add("invalid");
      valid = false;
    }
    if (!isValidOptionalEmail(email)) {
      if (regEmailError) regEmailError.textContent = "Please enter a valid email address.";
      if (regEmailInput) regEmailInput.classList.add("invalid");
      valid = false;
    }
    if (!/^\d{4}$/.test(pin)) {
      regPinError.textContent = "Create a 4-digit numeric PIN.";
      regPinInput.classList.add("invalid");
      valid = false;
    }
    if (addrLine1.length < 2 || addrLine3.length < 2 || address.length < 8) {
      regAddressError.textContent = "Please enter Flat/House No. and Area & Pincode.";
      if (regAddrLine1Input && addrLine1.length < 2) regAddrLine1Input.classList.add("invalid");
      if (regAddrLine3Input && addrLine3.length < 2) regAddrLine3Input.classList.add("invalid");
      valid = false;
    }
    if (!valid) return;

    regSubmitBtn.disabled = true;
    regSubmitBtn.textContent = "Saving profile...";

    const profile = {
      name,
      mobile,
      pin,
      address,
      email,
      gender,
      photo,
      lat: deliveryLocation.lat,
      lng: deliveryLocation.lng,
      distanceKm: deliveryLocation.distanceKm
    };
    try {
      await syncProfileToSheet(profile);
    } catch {
      // Save locally even if offline
    } finally {
      regSubmitBtn.disabled = false;
      regSubmitBtn.textContent = "Create Profile & Login";
    }

    saveUserProfileLocal(profile);
    refreshCurrentUserProfile();
    regDraftPhotoDataUrl = "";
    registerForm.reset();
    renderAvatarPreview(
      regPhotoPreviewImg,
      regPhotoPreviewInitials,
      "",
      "Lakhdatar",
      regRemovePhotoBtn
    );
    const shouldOpenOrders = pendingOpenMyOrders;
    pendingOpenMyOrders = false;
    closeAuthModal();
    showToast(`Profile created! Welcome, ${name.split(/\s+/)[0]}!`);
    if (shouldOpenOrders) {
      openMyOrdersModal();
    }
  });

  toggleEditProfileBtn.addEventListener("click", () => toggleEditProfileForm(true));
  cancelEditProfileBtn.addEventListener("click", () => toggleEditProfileForm(false));

  editProfileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!currentUser) return;
    clearEditProfileErrors();

    const updatedName = editProfileName.value.trim();
    const updatedEmail = editProfileEmail ? editProfileEmail.value.trim() : "";
    const updatedGender = getSelectedRadioValue("editGender");
    const newPin = editProfilePin ? editProfilePin.value.trim() : "";
    const addrLine1 = editAddrLine1Input ? editAddrLine1Input.value.trim() : "";
    const addrLine2 = editAddrLine2Input ? editAddrLine2Input.value.trim() : "";
    const addrLine3 = editAddrLine3Input ? editAddrLine3Input.value.trim() : "";
    const updatedAddress = joinAddressLines(addrLine1, addrLine2, addrLine3);
    const updatedPhoto = editDraftPhotoDataUrl;

    let valid = true;
    if (updatedName.length < 2) {
      editNameError.textContent = "Please enter your full name.";
      editProfileName.classList.add("invalid");
      valid = false;
    }
    if (!isValidOptionalEmail(updatedEmail)) {
      if (editEmailError) editEmailError.textContent = "Please enter a valid email address.";
      if (editProfileEmail) editProfileEmail.classList.add("invalid");
      valid = false;
    }
    if (newPin !== "" && !/^\d{4}$/.test(newPin)) {
      if (editPinError) editPinError.textContent = "PIN must be exactly 4 digits or left blank.";
      if (editProfilePin) editProfilePin.classList.add("invalid");
      valid = false;
    }
    if (addrLine1.length < 2 || addrLine3.length < 2 || updatedAddress.length < 8) {
      editAddressError.textContent = "Please enter Flat/House No. and Area & Pincode.";
      if (editAddrLine1Input && addrLine1.length < 2) editAddrLine1Input.classList.add("invalid");
      if (editAddrLine3Input && addrLine3.length < 2) editAddrLine3Input.classList.add("invalid");
      valid = false;
    }
    if (!valid) return;

    saveProfileChangesBtn.disabled = true;
    saveProfileChangesBtn.textContent = "Saving...";

    const updatedProfile = {
      ...currentUser,
      name: updatedName,
      mobile: currentUser.mobile,
      pin: newPin || currentUser.pin || "",
      address: updatedAddress,
      email: updatedEmail,
      gender: updatedGender,
      photo: updatedPhoto,
      lat: deliveryLocation.lat !== null ? deliveryLocation.lat : currentUser.lat,
      lng: deliveryLocation.lng !== null ? deliveryLocation.lng : currentUser.lng,
      distanceKm:
        deliveryLocation.distanceKm !== null
          ? deliveryLocation.distanceKm
          : currentUser.distanceKm
    };

    try {
      await syncProfileToSheet(updatedProfile);
    } catch {
      // Local update still applies
    } finally {
      saveProfileChangesBtn.disabled = false;
      saveProfileChangesBtn.textContent = "Save Changes";
    }

    saveUserProfileLocal(updatedProfile);
    await refreshCurrentUserProfile();
    renderProfileInfo();
    toggleEditProfileForm(false);
    showToast("Profile updated!");
  });

  logoutBtn.addEventListener("click", () => {
    clearUserProfileLocal();
    if (editingOrder) {
      saveEditingOrder(null);
      useRewardWallet = false;
      selectedRewardAmount = null;
      appliedCoupon = null;
      couponDraftCode = "";
      couponErrorMsg = "";
      syncAllCouponUIs();
      cart = [];
      saveCart();
      renderCart();
      renderProducts();
    }
    cachedMyOrders = [];
    closeProfileModal();
    showToast("Logged out successfully.");
  });

  checkoutForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmittingOrder || cart.length === 0) return;
    if (isDistanceOutOfRadius(deliveryLocation)) {
      syncAllLocationUIs();
      return;
    }
    clearFieldErrors();

    const name = customerNameInput.value.trim();
    const normalizedMobile = normalizeIndianMobile(customerMobileInput.value.trim());
    const address = deliveryAddressInput.value.trim();
    const isEditing = Boolean(editingOrder && editingOrder.orderId);
    const shouldSaveGuestProfile = !isEditing && !currentUser && saveProfileOnCheckout.checked;
    const checkoutPin = checkoutPinInput.value.trim();

    let valid = true;

    if (name.length < 2) {
      nameError.textContent = "Please enter your full name.";
      customerNameInput.classList.add("invalid");
      valid = false;
    }

    if (!/^[6-9]\d{9}$/.test(normalizedMobile)) {
      mobileError.textContent = "Enter a valid 10-digit Indian mobile number.";
      customerMobileInput.classList.add("invalid");
      valid = false;
    }

    if (address.length < 10) {
      addressError.textContent = "Please enter your complete house/flat & area address.";
      deliveryAddressInput.classList.add("invalid");
      valid = false;
    }

    if (shouldSaveGuestProfile && !/^\d{4}$/.test(checkoutPin)) {
      checkoutPinError.textContent = "Enter a 4-digit numeric PIN to save your profile.";
      checkoutPinInput.classList.add("invalid");
      valid = false;
    }

    if (!valid) return;

    const orderId = isEditing ? editingOrder.orderId : generateOrderId();
    const { total, rewardUsed } = getCartTotals();
    const formattedItems = formatItemsList();
    const cartItems = buildStructuredCartItems();
    const scheduleInfo = getSelectedScheduleDetails();
    const waUrl = buildWhatsAppOrderUrl(
      {
        name,
        mobile: normalizedMobile,
        address
      },
      orderId,
      isEditing,
      scheduleInfo
    );

    isSubmittingOrder = true;
    whatsappSubmitBtn.disabled = true;
    whatsappSubmitBtn.textContent = "Saving order...";

    if (isEditing) {
      const editPayload = {
        action: "editOrder",
        orderId,
        mobile: normalizedMobile,
        address,
        items: formattedItems,
        cartItems,
        scheduleLabel: scheduleInfo.scheduleLabel,
        scheduleDate: scheduleInfo.scheduleDate,
        coupon: appliedCoupon ? appliedCoupon.code : "",
        total
      };

      try {
        await fetch(GOOGLE_SCRIPT_URL, {
          method: "POST",
          mode: "no-cors",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify(editPayload)
        });
      } catch {
        // Proceed to WhatsApp even if offline
      } finally {
        isSubmittingOrder = false;
        whatsappSubmitBtn.innerHTML = defaultWhatsappBtnHtml;
        syncCheckoutSubmitAvailability();
      }

      saveEditingOrder(null);
      useRewardWallet = false;
      selectedRewardAmount = null;
      appliedCoupon = null;
      couponDraftCode = "";
      couponErrorMsg = "";
      syncAllCouponUIs();
      cart = [];
      saveCart();
      renderCart();
      renderProducts();
      checkoutForm.reset();
      resetScheduleToDefault();
      renderCart();
      closeCheckoutModal();

      window.open(waUrl, "_blank", "noopener");
      showToast(`Order #${orderId} updated!`);
      openMyOrdersModal();
      return;
    }

    const orderPayload = {
      orderId,
      name,
      phone: normalizedMobile,
      address,
      slot: scheduleInfo.scheduleLabel,
      scheduleLabel: scheduleInfo.scheduleLabel,
      scheduleDate: scheduleInfo.scheduleDate,
      items: formattedItems,
      cartItems,
      coupon: appliedCoupon ? appliedCoupon.code : "",
      rewardUsed,
      total
    };

    try {
      const requests = [
        fetch(GOOGLE_SCRIPT_URL, {
          method: "POST",
          mode: "no-cors",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify(orderPayload)
        })
      ];

      if (shouldSaveGuestProfile) {
        const newProfile = {
          name,
          mobile: normalizedMobile,
          pin: checkoutPin,
          address,
          lat: deliveryLocation.lat,
          lng: deliveryLocation.lng,
          distanceKm: deliveryLocation.distanceKm
        };
        requests.push(syncProfileToSheet(newProfile));
        saveUserProfileLocal(newProfile);
      }

      await Promise.all(requests);
    } catch {
      // Proceed to WhatsApp even if background logging fails offline
    } finally {
      isSubmittingOrder = false;
      whatsappSubmitBtn.innerHTML = defaultWhatsappBtnHtml;
      syncCheckoutSubmitAvailability();
    }

    saveLastOrderId(orderId);
    sentOrderIdEl.textContent = orderId;
    if (sentOrderSchedulePill) {
      sentOrderSchedulePill.textContent = scheduleInfo.scheduleLabel;
    }
    fallbackWhatsappLink.href = waUrl;
    checkoutExpressBanner.hidden = true;
    checkoutOrderSummary.hidden = true;
    if (checkoutCouponBox) checkoutCouponBox.hidden = true;
    if (checkoutRewardBox) checkoutRewardBox.hidden = true;
    checkoutForm.hidden = true;
    orderSentBox.hidden = false;

    if (rewardUsed > 0 && currentUser) {
      const nextBalance = Math.max(0, (Number(currentUser.rewardBalance) || 0) - rewardUsed);
      const nextUsed = Math.max(0, (Number(currentUser.totalRewardUsed) || 0) + rewardUsed);
      saveUserProfileLocal({
        ...currentUser,
        rewardBalance: nextBalance,
        totalRewardUsed: nextUsed
      });
    }
    useRewardWallet = false;
    selectedRewardAmount = null;
    clearPendingReferralCode();

    appliedCoupon = null;
    couponDraftCode = "";
    couponErrorMsg = "";
    syncAllCouponUIs();
    syncAllRewardWalletUIs();
    cart = [];
    saveCart();
    renderCart();
    renderProducts();
    checkoutForm.reset();
    resetScheduleToDefault();
    renderCart();

    if (rewardUsed > 0 && currentUser) {
      refreshCurrentUserProfile();
    }

    window.open(waUrl, "_blank", "noopener");
    showToast(`Order ${orderId} confirmed!`);
  });

  document.addEventListener("click", (event) => {
    const offerPill = event.target.closest('[data-action="select-coupon-pill"]');
    if (offerPill) {
      if (appliedCoupon) return;
      const code = String(offerPill.dataset.code || "").trim().toUpperCase();
      couponDraftCode = code;
      couponErrorMsg = "";
      syncAllCouponUIs();
      const parentBox = offerPill.closest("[data-coupon-box]");
      const inputEl = parentBox?.querySelector("[data-coupon-input]");
      if (inputEl) {
        inputEl.value = code;
        inputEl.focus();
      }
      return;
    }

    const applyBtn = event.target.closest('[data-action="apply-coupon"]');
    if (applyBtn) {
      const parentBox = applyBtn.closest("[data-coupon-box]");
      const inputEl = parentBox?.querySelector("[data-coupon-input]");
      applyCouponCode(inputEl ? inputEl.value : couponDraftCode);
      return;
    }

    const removeBtn = event.target.closest('[data-action="remove-coupon"]');
    if (removeBtn) {
      removeAppliedCoupon();
    }
  });

  document.addEventListener("input", (event) => {
    const couponInput = event.target.closest("[data-coupon-input]");
    if (!couponInput) return;
    const upper = couponInput.value.toUpperCase();
    if (couponInput.value !== upper) {
      couponInput.value = upper;
    }
    couponDraftCode = upper;
    if (couponErrorMsg) {
      couponErrorMsg = "";
      syncAllCouponUIs();
    } else {
      document.querySelectorAll("[data-coupon-input]").forEach((otherInput) => {
        if (otherInput !== couponInput) otherInput.value = upper;
      });
    }
  });

  document.addEventListener("keydown", (event) => {
    const couponInput = event.target.closest("[data-coupon-input]");
    if (couponInput && event.key === "Enter") {
      event.preventDefault();
      if (!appliedCoupon && !isApplyingCoupon) {
        applyCouponCode(couponInput.value);
      }
    }
  });

  if (copyReferralCodeBtn) {
    copyReferralCodeBtn.addEventListener("click", async () => {
      const code = String(currentUser?.referralCode || "").trim().toUpperCase();
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        showToast(`Referral code ${code} copied!`);
      } catch {
        const tempInput = document.createElement("input");
        tempInput.value = code;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand("copy");
        tempInput.remove();
        showToast(`Referral code ${code} copied!`);
      }
    });
  }

  document.addEventListener("change", (event) => {
    const toggle = event.target.closest("[data-reward-toggle]");
    if (!toggle) return;
    useRewardWallet = Boolean(toggle.checked);
    const { maxUsableReward } = getCartTotals();
    if (useRewardWallet) {
      selectedRewardAmount = maxUsableReward;
    } else {
      selectedRewardAmount = null;
    }
    renderCart();
    if (checkoutModal && !checkoutModal.hidden) {
      renderCheckoutSummary();
    }
  });

  document.addEventListener("input", (event) => {
    const amtInput = event.target.closest("[data-reward-amount-input]");
    if (!amtInput) return;
    const rawVal = amtInput.value.trim();
    if (rawVal === "") {
      selectedRewardAmount = 0;
    } else {
      const parsed = Math.round(Number(rawVal));
      selectedRewardAmount = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
    }
    renderCart();
    if (checkoutModal && !checkoutModal.hidden) {
      renderCheckoutSummary();
    }
  });

  if (scheduleModeInstant) {
    scheduleModeInstant.addEventListener("change", handleScheduleModeChange);
  }
  if (scheduleModeScheduled) {
    scheduleModeScheduled.addEventListener("change", handleScheduleModeChange);
  }

  function createPinDivIcon(fillColor) {
    return L.divIcon({
      className: "shop-map-pin-icon",
      html: `<svg width="30" height="40" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg"><path d="M15 0C6.716 0 0 6.716 0 15c0 10.5 15 25 15 25s15-14.5 15-25C30 6.716 23.284 0 15 0z" fill="${fillColor}" stroke="#FFFFFF" stroke-width="2"/><circle cx="15" cy="14" r="5.5" fill="#FFFFFF"/></svg>`,
      iconSize: [30, 40],
      iconAnchor: [15, 40],
      popupAnchor: [0, -34]
    });
  }

  function initShopDeliveryMap() {
    if (openKitchenGoogleMapsBtn) {
      openKitchenGoogleMapsBtn.href = `https://maps.google.com/?q=${KITCHEN_LAT},${KITCHEN_LNG}`;
    }
    if (!shopDeliveryMapEl || typeof L === "undefined" || shopMap) return;

    try {
      shopMap = L.map(shopDeliveryMapEl, {
        center: [KITCHEN_LAT, KITCHEN_LNG],
        zoom: 14,
        scrollWheelZoom: false
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(shopMap);

      const kitchenMarker = L.marker([KITCHEN_LAT, KITCHEN_LNG], {
        icon: createPinDivIcon("#2E7D32")
      }).addTo(shopMap);
      kitchenMarker.bindPopup(
        "<strong>Lakhdatar Freshcut Veggies — Prep Kitchen</strong><br>41, 3rd Floor, Sargam Park Society, Aai Mata Road, Parvat Patiya, Surat - 395010"
      );

      shopRadiusCircle = L.circle([KITCHEN_LAT, KITCHEN_LNG], {
        radius: MAX_DELIVERY_KM * 1000,
        color: "#2E7D32",
        fillColor: "#4CAF50",
        fillOpacity: 0.16,
        weight: 2
      }).addTo(shopMap);

      shopMap.fitBounds(shopRadiusCircle.getBounds(), { padding: [24, 24] });
    } catch {
      // Fail gracefully if Leaflet or tiles are unavailable
    }
  }

  function updateMapLocationStatusBadge(distanceKm) {
    if (!mapLocationBadge) return;
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      mapLocationBadge.hidden = true;
      return;
    }
    const isInside = distanceKm <= MAX_DELIVERY_KM;
    mapLocationBadge.className = `map-location-badge ${isInside ? "available" : "outside"}`;
    mapLocationBadge.textContent = isInside
      ? `Delivery Available • ${distanceKm.toFixed(1)} km from kitchen`
      : `Outside ${MAX_DELIVERY_KM} km Zone • ${distanceKm.toFixed(1)} km away`;
    mapLocationBadge.hidden = false;
  }

  function plotCustomerOnShopMap(lat, lng, distanceKm) {
    updateMapLocationStatusBadge(distanceKm);
    if (!shopMap || typeof L === "undefined") return;

    const popupText =
      distanceKm <= MAX_DELIVERY_KM
        ? `<strong>Your Location</strong><br>Delivery Available • ${distanceKm.toFixed(1)} km from kitchen`
        : `<strong>Your Location</strong><br>Outside ${MAX_DELIVERY_KM} km Zone • ${distanceKm.toFixed(1)} km away`;

    if (customerMapMarker) {
      customerMapMarker.setLatLng([lat, lng]).setPopupContent(popupText);
    } else {
      customerMapMarker = L.marker([lat, lng], {
        icon: createPinDivIcon("#1976D2")
      }).addTo(shopMap);
      customerMapMarker.bindPopup(popupText);
    }
    customerMapMarker.openPopup();

    const bothPinsBounds = L.latLngBounds([
      [KITCHEN_LAT, KITCHEN_LNG],
      [lat, lng]
    ]);
    shopMap.fitBounds(bothPinsBounds, { padding: [40, 40], maxZoom: 14 });
  }

  if (checkMapLocationBtn) {
    checkMapLocationBtn.addEventListener("click", () => {
      if (mapLocationError) mapLocationError.textContent = "";

      if (!("geolocation" in navigator)) {
        if (mapLocationError) {
          mapLocationError.textContent = "GPS is not supported by your browser.";
        }
        return;
      }

      const originalHtml = checkMapLocationBtn.innerHTML;
      checkMapLocationBtn.disabled = true;
      checkMapLocationBtn.textContent = "Locating on map...";

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const lat = Number(position.coords.latitude.toFixed(6));
          const lng = Number(position.coords.longitude.toFixed(6));
          const distanceKm = await calculateRoadDistanceKm(lat, lng);

          deliveryLocation = { lat, lng, distanceKm, source: "gps" };
          if (currentUser) {
            saveUserProfileLocal({ ...currentUser, lat, lng, distanceKm });
          }

          syncAllLocationUIs();
          renderCart();
          if (!checkoutModal.hidden) {
            renderCheckoutSummary();
          }
          plotCustomerOnShopMap(lat, lng, distanceKm);

          checkMapLocationBtn.disabled = false;
          checkMapLocationBtn.innerHTML = originalHtml;
          showToast(
            distanceKm <= MAX_DELIVERY_KM
              ? `Delivery available • ${distanceKm.toFixed(1)} km from kitchen`
              : `Outside ${MAX_DELIVERY_KM} km zone (${distanceKm.toFixed(1)} km away)`
          );
        },
        (err) => {
          checkMapLocationBtn.disabled = false;
          checkMapLocationBtn.innerHTML = originalHtml;
          let msg = "Could not detect GPS location. Please allow location permission.";
          if (err.code === err.PERMISSION_DENIED) {
            msg = "Location permission denied. Please enable GPS to view your pin on the map.";
          }
          if (mapLocationError) mapLocationError.textContent = msg;
        },
        {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0
        }
      );
    });
  }

  const navbarEl = document.getElementById("navbar");
  const quickNavLinks = document.querySelectorAll(".quick-nav-link");
  const trackedSectionIds = ["home", "products", "delivery-map", "contact"];
  const trackedSections = trackedSectionIds
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  let manualNavLockUntil = 0;

  function getHeaderScrollOffset() {
    const headerHeight = navbarEl ? navbarEl.offsetHeight : 96;
    return headerHeight + 10;
  }

  function syncSectionScrollOffsets() {
    const marginTop = `${getHeaderScrollOffset()}px`;
    trackedSections.forEach((sec) => {
      sec.style.scrollMarginTop = marginTop;
    });
    document.documentElement.style.scrollPaddingTop = marginTop;
  }

  function setActiveQuickNav(sectionId) {
    quickNavLinks.forEach((link) => {
      link.classList.toggle("active", link.dataset.section === sectionId);
    });
  }

  function updateActiveQuickNavFromPosition() {
    if (Date.now() < manualNavLockUntil || trackedSections.length === 0) return;

    if (window.scrollY < 40) {
      setActiveQuickNav("home");
      return;
    }

    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 24) {
      setActiveQuickNav("contact");
      return;
    }

    const probeY = Math.max(getHeaderScrollOffset() + 140, Math.round(window.innerHeight * 0.35));
    let activeId = trackedSections[0].id;
    trackedSections.forEach((sec) => {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= probeY) {
        activeId = sec.id;
      }
    });
    setActiveQuickNav(activeId);
  }

  function initQuickNavigation() {
    syncSectionScrollOffsets();
    window.addEventListener("resize", syncSectionScrollOffsets);

    quickNavLinks.forEach((link) => {
      link.addEventListener("click", (event) => {
        const targetId = link.dataset.section || (link.getAttribute("href") || "").replace(/^#/, "");
        const targetEl = targetId ? document.getElementById(targetId) : null;
        if (!targetEl) return;

        event.preventDefault();
        syncSectionScrollOffsets();
        setActiveQuickNav(targetId);
        manualNavLockUntil = Date.now() + 900;
        if (targetId === "home") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }

        if (targetId === "delivery-map" && shopMap) {
          setTimeout(() => {
            shopMap.invalidateSize();
          }, 380);
        }
      });
    });

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting && entry.target.id === "delivery-map" && shopMap) {
              shopMap.invalidateSize();
            }
          });
          updateActiveQuickNavFromPosition();
        },
        {
          rootMargin: "-90px 0px -35% 0px",
          threshold: [0, 0.15, 0.4]
        }
      );
      trackedSections.forEach((sec) => observer.observe(sec));
    }

    window.addEventListener("scroll", updateActiveQuickNavFromPosition, { passive: true });
    updateActiveQuickNavFromPosition();
  }

  const installGuideModal = document.getElementById("installGuideModal");
  const installGuideTitle = document.getElementById("installGuideTitle");
  const installGuideSubtitle = document.getElementById("installGuideSubtitle");
  const installGuideSteps = document.getElementById("installGuideSteps");
  const closeInstallGuideBtn = document.getElementById("closeInstallGuideBtn");
  const closeInstallGuideBottomBtn = document.getElementById("closeInstallGuideBottomBtn");
  let deferredInstallPrompt = null;

  function isAppInstalled() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
  }

  function isIosDevice() {
    const ua = navigator.userAgent || "";
    return (
      /iPad|iPhone|iPod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  }

  function syncInstallButtonsVisibility() {
    const installed = isAppInstalled();
    document.querySelectorAll('[data-action="install-app"]').forEach((btn) => {
      btn.hidden = installed;
    });
    document.querySelectorAll("[data-install-container]").forEach((wrap) => {
      wrap.hidden = installed;
    });
  }

  function closeInstallGuideModal() {
    if (!installGuideModal) return;
    installGuideModal.hidden = true;
    syncOverlayVisibility();
  }

  function openInstallGuideModal(mode = "fallback") {
    if (!installGuideModal || !installGuideSteps) return;
    closeCartDrawer();
    closeCheckoutModal();
    closeMyOrdersModal();
    closeAuthModal();
    closeProfileModal();

    if (mode === "ios") {
      if (installGuideTitle) installGuideTitle.textContent = "Install on iPhone / iPad";
      if (installGuideSubtitle) {
        installGuideSubtitle.textContent = "Follow these 3 quick steps in Safari:";
      }
      installGuideSteps.innerHTML = [
        "Tap the Share icon (↑) at the bottom of Safari",
        "Tap 'Add to Home Screen'",
        "Tap 'Add'"
      ]
        .map((step) => `<li>${escapeHtml(step)}</li>`)
        .join("");
    } else {
      if (installGuideTitle) installGuideTitle.textContent = "Add App to Home Screen";
      if (installGuideSubtitle) {
        installGuideSubtitle.textContent = "Install directly from your browser menu:";
      }
      installGuideSteps.innerHTML = [
        "Tap the 3-dot menu (⋮) in the top corner",
        "Tap 'Open in Chrome' (if opened from WhatsApp)",
        "Tap 'Install app' or 'Add to Home screen'"
      ]
        .map((step) => `<li>${escapeHtml(step)}</li>`)
        .join("");
    }

    installGuideModal.hidden = false;
    syncOverlayVisibility();
  }

  async function handleInstallAppClick() {
    if (isAppInstalled()) {
      syncInstallButtonsVisibility();
      return;
    }

    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      try {
        await deferredInstallPrompt.userChoice;
      } catch {
        // Ignore dismissed choice errors
      }
      deferredInstallPrompt = null;
      syncInstallButtonsVisibility();
      return;
    }

    if (isIosDevice()) {
      openInstallGuideModal("ios");
    } else {
      openInstallGuideModal("fallback");
    }
  }

  function initPwaSupport() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }

    syncInstallButtonsVisibility();

    const standaloneMedia = window.matchMedia("(display-mode: standalone)");
    if (standaloneMedia && typeof standaloneMedia.addEventListener === "function") {
      standaloneMedia.addEventListener("change", syncInstallButtonsVisibility);
    }

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      syncInstallButtonsVisibility();
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      syncInstallButtonsVisibility();
      closeInstallGuideModal();
      showToast("App installed! Check your Home Screen.");
    });

    document.querySelectorAll('[data-action="install-app"]').forEach((btn) => {
      btn.addEventListener("click", handleInstallAppClick);
    });

    if (closeInstallGuideBtn) {
      closeInstallGuideBtn.addEventListener("click", closeInstallGuideModal);
    }
    if (closeInstallGuideBottomBtn) {
      closeInstallGuideBottomBtn.addEventListener("click", closeInstallGuideModal);
    }
  }

  clearAfterOrderBtn.addEventListener("click", () => {
    orderSentBox.hidden = true;
    closeCheckoutModal();
  });

  // Initial Render & Live Catalog Fetch
  captureReferralCodeFromUrl();
  document.getElementById("currentYear").textContent = String(new Date().getFullYear());
  syncAuthNavUI();
  syncAllLocationUIs();
  syncAllCouponUIs();
  resetScheduleToDefault();
  renderCategoryTabs();
  renderCart();
  initShopDeliveryMap();
  initQuickNavigation();
  initPwaSupport();
  ensureUserLocationDistance();
  if (currentUser) {
    refreshCurrentUserProfile();
  }
  recoverPreloadBrokenImages();
  fetchSettings();
  fetchCoupons();
  fetchProducts();
})();
