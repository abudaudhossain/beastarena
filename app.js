/* Paste your deployed Google Apps Script Web App URL below. */
const GOOGLE_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzf8-5IxiV1PL_hQ6Y1dggs8VizF6LksxSIMyIY7Af9OzBBKju0jV5iYGKUipcQkIHwTg/exec';

const form = document.getElementById('registrationForm');
const proofInput = document.getElementById('proof');
const fileName = document.getElementById('fileName');
const message = document.getElementById('formMessage');
const submitBtn = document.getElementById('submitBtn');

const SUBMIT_LABEL = 'SUBMIT REGISTRATION';
const MAX_CLIENT_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

let isSubmitting = false;

document.getElementById('year').textContent = String(new Date().getFullYear());

proofInput.addEventListener('change', () => {
  fileName.textContent = proofInput.files[0]?.name || 'Upload your screenshot';
});

function setSubmitting(active, statusText) {
  isSubmitting = active;
  submitBtn.disabled = active;

  if (active) {
    submitBtn.textContent = statusText || 'SUBMITTING…';
    return;
  }

  submitBtn.textContent = '';
  submitBtn.append(document.createTextNode(SUBMIT_LABEL + ' '));
  const arrow = document.createElement('span');
  arrow.textContent = '→';
  submitBtn.append(arrow);
}

function showMessage(text, type) {
  message.textContent = text;
  message.classList.remove('is-error', 'is-success', 'is-info');
  if (type === 'error') message.classList.add('is-error');
  if (type === 'success') message.classList.add('is-success');
  if (type === 'info') message.classList.add('is-info');
}

function clearMessage() {
  message.textContent = '';
  message.classList.remove('is-error', 'is-success', 'is-info');
}

function normalizeYouTubeChannelUrl(value) {
  let raw = String(value || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  return raw;
}

function isValidYouTubeChannelUrl(value) {
  const raw = normalizeYouTubeChannelUrl(value);
  if (!raw) return false;

  // Avoid URL() quirks with @handles; validate with a stable pattern.
  const match = raw.match(
    /^https:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9._-]{1,100}|channel\/[A-Za-z0-9_-]{1,64}|c\/[A-Za-z0-9._-]{1,100}|user\/[A-Za-z0-9._-]{1,100})\/?(?:[?#].*)?$/i
  );
  return Boolean(match);
}

function resizeImage(file, maxSide = 1600, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      image.onerror = reject;
      image.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function mapBackendMessage(result) {
  if (result && typeof result.message === 'string' && result.message.trim()) {
    return result.message.trim();
  }

  const code = result && result.code;
  const fallbacks = {
    MISSING_PAYLOAD: 'Registration data is missing. Please submit the form again.',
    INVALID_DATA: 'Please complete all required fields.',
    INVALID_EMAIL: 'Please enter a valid email address.',
    INVALID_CHANNEL_URL: 'Please enter a valid YouTube channel URL.',
    DUPLICATE_EMAIL: 'This email address is already registered.',
    DUPLICATE_CHANNEL: 'This YouTube channel has already been registered.',
    INVALID_SCREENSHOT: 'Please upload a valid subscription screenshot.',
    INVALID_IMAGE_TYPE: 'Please upload a JPG, PNG, or WEBP image.',
    IMAGE_TOO_LARGE: 'Your screenshot must be smaller than 5 MB.',
    FIELD_TOO_LONG: 'One or more fields are too long. Please shorten your entries.',
    SERVER_BUSY: 'The server is busy. Please wait a moment and try again.',
    INTERNAL_SERVER_ERROR: 'Something went wrong while processing your registration. Please try again.'
  };

  return fallbacks[code] || 'Submission could not be completed. Please try again.';
}

async function submitRegistration(payload) {
  // URLSearchParams keeps Content-Type as application/x-www-form-urlencoded,
  // which avoids a CORS preflight that Google Apps Script cannot answer.
  const response = await fetch(GOOGLE_APPS_SCRIPT_URL, {
    method: 'POST',
    body: new URLSearchParams({ payload: JSON.stringify(payload) }),
    redirect: 'follow',
    credentials: 'omit'
  });

  const raw = await response.text();
  let result;

  try {
    result = JSON.parse(raw);
  } catch {
    const error = new Error('INVALID_JSON_RESPONSE');
    error.code = 'INVALID_JSON_RESPONSE';
    throw error;
  }

  return result;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (isSubmitting) return;

  clearMessage();

  if (!GOOGLE_APPS_SCRIPT_URL || GOOGLE_APPS_SCRIPT_URL.startsWith('PASTE_')) {
    showMessage('Website setup incomplete: Google Sheets connection URL has not been added yet.', 'error');
    return;
  }

  const formData = new FormData(form);
  const fullName = String(formData.get('fullName') || '').trim();
  const email = String(formData.get('email') || '').trim();
  const channelUrl = normalizeYouTubeChannelUrl(formData.get('channelUrl'));

  if (!fullName) {
    showMessage('Please enter your full name.', 'error');
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showMessage('Please enter a valid email address.', 'error');
    return;
  }

  if (channelUrl && !isValidYouTubeChannelUrl(channelUrl)) {
    showMessage('Please enter a valid YouTube channel URL.', 'error');
    return;
  }

  const file = proofInput.files[0];
  if (!file) {
    showMessage('Please upload a subscription screenshot.', 'error');
    return;
  }

  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    showMessage('Please upload a JPG, PNG or WEBP image.', 'error');
    return;
  }

  if (file.size > MAX_CLIENT_FILE_BYTES) {
    showMessage('Screenshot must be 4 MB or smaller.', 'error');
    return;
  }

  setSubmitting(true, 'PREPARING YOUR SUBMISSION…');
  showMessage('Preparing your registration…', 'info');

  try {
    const data = Object.fromEntries(formData.entries());
    delete data.proof;
    delete data.consent;
    data.fullName = fullName;
    data.email = email;
    data.channelUrl = channelUrl;
    data.channelName = String(data.channelName || '').trim();
    data.country = String(data.country || '').trim();
    data.discord = String(data.discord || '').trim();
    data.screenshotData = await resizeImage(file);
    data.screenshotMimeType = 'image/jpeg';
    data.submittedAt = new Date().toISOString();

    setSubmitting(true, 'SUBMITTING…');
    showMessage('Submitting your registration…', 'info');

    const result = await submitRegistration(data);

    if (result && result.success === true) {
      showMessage(
        result.message ||
          'Your registration has been submitted successfully and is awaiting manual verification.',
        'success'
      );
      form.reset();
      fileName.textContent = 'Upload your screenshot';
      return;
    }

    showMessage(mapBackendMessage(result), 'error');
  } catch (error) {
    if (error && error.code === 'INVALID_JSON_RESPONSE') {
      showMessage(
        'Unexpected server response. Please redeploy the Apps Script backend and try again.',
        'error'
      );
    } else {
      // Network failures and CORS blocks typically surface as TypeError / Failed to fetch.
      showMessage('Unable to connect to the server. Please try again.', 'error');
    }
  } finally {
    setSubmitting(false);
  }
});

/* ——— Visual interactions (UI only; form logic above is unchanged) ——— */
(function initVisualInteractions() {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mobile navigation
  const toggle = document.querySelector('.nav-toggle');
  const mobileNav = document.getElementById('mobileNav');

  function closeMobileNav() {
    if (!toggle || !mobileNav) return;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
    mobileNav.hidden = true;
  }

  if (toggle && mobileNav) {
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!open));
      toggle.setAttribute('aria-label', open ? 'Open menu' : 'Close menu');
      mobileNav.hidden = open;
    });

    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeMobileNav);
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth >= 900) closeMobileNav();
    });
  }

  // Reveal on scroll
  const revealEls = document.querySelectorAll('.reveal');
  if (reduceMotion) {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  } else if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  // Animated counters
  function formatCount(value, format) {
    if (format === 'comma') return value.toLocaleString('en-US');
    return String(value);
  }

  function animateCounter(el) {
    const target = Number(el.dataset.target || 0);
    const format = el.dataset.format || '';
    if (!Number.isFinite(target)) return;

    if (reduceMotion) {
      el.textContent = formatCount(target, format);
      return;
    }

    const duration = 1400;
    const start = performance.now();

    function tick(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = formatCount(Math.round(target * eased), format);
      if (progress < 1) requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  }

  const counters = document.querySelectorAll('.counter');
  if (counters.length) {
    if (reduceMotion) {
      counters.forEach(animateCounter);
    } else if ('IntersectionObserver' in window) {
      const counterObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            animateCounter(entry.target);
            counterObserver.unobserve(entry.target);
          });
        },
        { threshold: 0.4 }
      );
      counters.forEach((el) => counterObserver.observe(el));
    } else {
      counters.forEach(animateCounter);
    }
  }
})();
