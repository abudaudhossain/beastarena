/**
 * BeastArena Registration Backend
 * Google Apps Script
 *
 * Features:
 * - Consistent JSON responses via ContentService
 * - Google Sheets registration storage
 * - Private Google Drive screenshot storage
 * - Duplicate email/channel prevention
 * - Screenshot validation
 * - Formula injection protection
 * - Concurrent request protection (LockService)
 * - Safe error codes (no internal details exposed)
 */

const CONFIG = {
  SPREADSHEET_ID: '',
  SHEET_NAME: 'Registrations',
  DRIVE_FOLDER_ID: '',

  MAX_SCREENSHOT_SIZE: 5 * 1024 * 1024, // 5 MB
  MAX_FIELD_LENGTH: 500,
  MAX_CHANNEL_URL_LENGTH: 2048,
  MAX_EMAIL_LENGTH: 254,
  MAX_SCREENSHOT_PAYLOAD: 8 * 1024 * 1024,

  ALLOWED_IMAGE_TYPES: [
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
};

/**
 * Typed application error with a public error code.
 */
function AppError_(code, message) {
  const err = new Error(message);
  err.name = 'AppError';
  err.code = code;
  err.isAppError = true;
  return err;
}

/**
 * GET: Health check (JSON)
 */
function doGet() {
  return jsonResponse_({
    success: true,
    code: 'SERVICE_OK',
    message: 'BeastArena registration service is running.'
  });
}

/**
 * POST: Registration submission
 * Expects application/x-www-form-urlencoded with a `payload` field
 * containing a JSON string (avoids CORS preflight from browsers).
 */
function doPost(e) {
  let uploadedFile = null;
  let lock = null;

  try {
    if (!e || !e.parameter || !e.parameter.payload) {
      throw AppError_(
        'MISSING_PAYLOAD',
        'Registration data is missing. Please submit the form again.'
      );
    }

    var data;
    try {
      data = JSON.parse(e.parameter.payload);
    } catch (parseErr) {
      console.error('Invalid payload JSON: ' + parseErr.message);
      throw AppError_(
        'INVALID_DATA',
        'Invalid registration data. Please check your details and try again.'
      );
    }

    validate_(data);

    lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      throw AppError_(
        'SERVER_BUSY',
        'The server is busy. Please wait a moment and try again.'
      );
    }

    const sheet = getSheet_();
    checkDuplicate_(sheet, data);

    const screenshot = decodeScreenshot_(data.screenshotData);
    const folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
    uploadedFile = folder.createFile(screenshot);

    // Keep screenshot private — never expose public sharing
    uploadedFile.setSharing(
      DriveApp.Access.PRIVATE,
      DriveApp.Permission.NONE
    );

    sheet.appendRow([
      new Date(),
      safe_(data.fullName),
      safe_(data.email).toLowerCase(),
      safe_(data.channelName || ''),
      safe_(data.channelUrl || ''),
      safe_(data.country || ''),
      safe_(data.discord || ''),
      uploadedFile.getUrl(),
      'Pending',
      ''
    ]);

    SpreadsheetApp.flush();

    return successResponse_({ status: 'Pending' });

  } catch (err) {
    console.error(
      'BeastArena registration error [' +
      ((err && err.code) || 'UNKNOWN') + ']: ' +
      ((err && err.stack) || (err && err.message) || String(err))
    );

    if (uploadedFile) {
      try {
        uploadedFile.setTrashed(true);
      } catch (cleanupError) {
        console.error('File cleanup failed: ' + cleanupError);
      }
    }

    if (err && err.isAppError) {
      return errorResponse_(err.code, err.message);
    }

    return errorResponse_(
      'INTERNAL_SERVER_ERROR',
      'Something went wrong while processing your registration. Please try again.'
    );

  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

/**
 * JSON success response
 */
function successResponse_(data) {
  return jsonResponse_({
    success: true,
    code: 'REGISTRATION_SUCCESS',
    message: 'Your registration has been submitted successfully and is awaiting manual verification.',
    data: data || { status: 'Pending' }
  });
}

/**
 * JSON failure response
 */
function errorResponse_(code, message) {
  return jsonResponse_({
    success: false,
    code: code || 'INTERNAL_SERVER_ERROR',
    message: message || 'Something went wrong. Please try again.'
  });
}

/**
 * ContentService JSON output
 */
function jsonResponse_(body) {
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Get or create registration sheet
 */
function getSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  let sheet = ss.getSheetByName(CONFIG.SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      'Submitted At',
      'Full Name',
      'Email',
      'YouTube Channel Name',
      'YouTube Channel URL',
      'Country',
      'Discord Username',
      'Screenshot (Private Drive)',
      'Verification Status',
      'Admin Notes'
    ]);
    sheet.setFrozenRows(1);
  }

  return sheet;
}

/**
 * Validate registration data
 */
function validate_(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    throw AppError_(
      'INVALID_DATA',
      'Invalid registration data. Please check your details and try again.'
    );
  }

  // Required: full name, email, subscription screenshot
  const required = ['fullName', 'email', 'screenshotData'];

  for (var i = 0; i < required.length; i++) {
    var key = required[i];
    if (typeof d[key] !== 'string' || !d[key].trim()) {
      if (key === 'screenshotData') {
        throw AppError_(
          'INVALID_SCREENSHOT',
          'Please upload a subscription screenshot.'
        );
      }
      throw AppError_(
        'INVALID_DATA',
        'Please complete all required fields.'
      );
    }
  }

  if (
    d.fullName.length > CONFIG.MAX_FIELD_LENGTH ||
    (d.channelName && String(d.channelName).length > CONFIG.MAX_FIELD_LENGTH) ||
    (d.country && String(d.country).length > CONFIG.MAX_FIELD_LENGTH) ||
    (d.discord && String(d.discord).length > CONFIG.MAX_FIELD_LENGTH)
  ) {
    throw AppError_(
      'FIELD_TOO_LONG',
      'One or more fields are too long. Please shorten your entries.'
    );
  }

  const email = d.email.trim();
  if (
    email.length > CONFIG.MAX_EMAIL_LENGTH ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw AppError_(
      'INVALID_EMAIL',
      'Please enter a valid email address.'
    );
  }

  // YouTube channel URL is optional; validate only when provided
  if (typeof d.channelUrl === 'string' && d.channelUrl.trim()) {
    d.channelUrl = normalizeYouTubeChannelUrl_(d.channelUrl);

    if (d.channelUrl.length > CONFIG.MAX_CHANNEL_URL_LENGTH) {
      throw AppError_(
        'FIELD_TOO_LONG',
        'Your YouTube channel URL is too long.'
      );
    }

    if (!isValidYouTubeChannelUrl_(d.channelUrl)) {
      throw AppError_(
        'INVALID_CHANNEL_URL',
        'Please enter a valid YouTube channel URL.'
      );
    }
  }

  if (d.screenshotData.length > CONFIG.MAX_SCREENSHOT_PAYLOAD) {
    throw AppError_(
      'IMAGE_TOO_LARGE',
      'Your screenshot must be smaller than 5 MB.'
    );
  }
}

/**
 * Normalize optional YouTube URLs (trim + add https if missing).
 */
function normalizeYouTubeChannelUrl_(value) {
  var raw = String(value || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) {
    raw = 'https://' + raw;
  }
  return raw;
}

/**
 * Accept legitimate YouTube channel URL formats:
 * - https://www.youtube.com/@channelname
 * - https://youtube.com/channel/CHANNEL_ID
 * - https://www.youtube.com/c/channelname
 * - https://www.youtube.com/user/channelname
 *
 * Uses regex instead of URL() because Apps Script can mishandle @handles.
 */
function isValidYouTubeChannelUrl_(urlString) {
  var raw = normalizeYouTubeChannelUrl_(urlString);
  if (!raw) return false;

  return /^https:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9._-]{1,100}|channel\/[A-Za-z0-9_-]{1,64}|c\/[A-Za-z0-9._-]{1,100}|user\/[A-Za-z0-9._-]{1,100})\/?(?:[?#].*)?$/i.test(raw);
}

/**
 * Screenshot validation and decoding
 */
function decodeScreenshot_(data) {
  const match = String(data).match(
    /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/
  );

  if (!match) {
    throw AppError_(
      'INVALID_SCREENSHOT',
      'Please upload a valid subscription screenshot.'
    );
  }

  const mimeType = match[1];
  const base64 = match[2];

  if (CONFIG.ALLOWED_IMAGE_TYPES.indexOf(mimeType) === -1) {
    throw AppError_(
      'INVALID_IMAGE_TYPE',
      'Please upload a JPG, PNG, or WEBP image.'
    );
  }

  var bytes;
  try {
    bytes = Utilities.base64Decode(base64);
  } catch (decodeErr) {
    console.error('Base64 decode failed: ' + decodeErr.message);
    throw AppError_(
      'INVALID_SCREENSHOT',
      'Please upload a valid subscription screenshot.'
    );
  }

  if (!bytes.length) {
    throw AppError_(
      'INVALID_SCREENSHOT',
      'Please upload a valid subscription screenshot.'
    );
  }

  if (bytes.length > CONFIG.MAX_SCREENSHOT_SIZE) {
    throw AppError_(
      'IMAGE_TOO_LARGE',
      'Your screenshot must be smaller than 5 MB.'
    );
  }

  if (!validImageSignature_(bytes, mimeType)) {
    throw AppError_(
      'INVALID_SCREENSHOT',
      'Please upload a valid subscription screenshot.'
    );
  }

  const extensions = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  };

  return Utilities.newBlob(
    bytes,
    mimeType,
    'BeastArena_' + Date.now() + '.' + extensions[mimeType]
  );
}

/**
 * Verify image file signature
 */
function validImageSignature_(bytes, mimeType) {
  const b = bytes.map(function (v) {
    return v & 255;
  });

  if (mimeType === 'image/jpeg') {
    return b[0] === 0xFF &&
           b[1] === 0xD8 &&
           b[2] === 0xFF;
  }

  if (mimeType === 'image/png') {
    return b[0] === 0x89 &&
           b[1] === 0x50 &&
           b[2] === 0x4E &&
           b[3] === 0x47 &&
           b[4] === 0x0D &&
           b[5] === 0x0A &&
           b[6] === 0x1A &&
           b[7] === 0x0A;
  }

  if (mimeType === 'image/webp') {
    return String.fromCharCode.apply(null, b.slice(0, 4)) === 'RIFF' &&
           String.fromCharCode.apply(null, b.slice(8, 12)) === 'WEBP';
  }

  return false;
}

/**
 * Check duplicate email and channel URL
 */
function checkDuplicate_(sheet, data) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  // Columns C–E: Email, Channel Name, Channel URL
  const rows = sheet.getRange(2, 3, lastRow - 1, 3).getDisplayValues();
  const email = data.email.trim().toLowerCase();
  const hasChannel = typeof data.channelUrl === 'string' && !!data.channelUrl.trim();
  const channel = hasChannel ? normalizeChannelUrl_(data.channelUrl) : '';

  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var existingEmail = String(row[0]).trim().toLowerCase();
    var existingChannelRaw = String(row[2] || '').trim();
    var existingChannel = existingChannelRaw
      ? normalizeChannelUrl_(existingChannelRaw)
      : '';

    if (existingEmail === email) {
      throw AppError_(
        'DUPLICATE_EMAIL',
        'This email address is already registered.'
      );
    }

    // Only compare channel when both values are present
    if (hasChannel && existingChannel && existingChannel === channel) {
      throw AppError_(
        'DUPLICATE_CHANNEL',
        'This YouTube channel has already been registered.'
      );
    }
  }
}

/**
 * Normalize YouTube channel URL for duplicate comparison
 */
function normalizeChannelUrl_(url) {
  var raw = normalizeYouTubeChannelUrl_(url).toLowerCase();
  raw = raw.replace(/^https:\/\/(www\.|m\.)?/, 'youtube.com/');
  raw = raw.replace(/[?#].*$/, '');
  raw = raw.replace(/\/+$/, '');
  return raw;
}

/**
 * Protect Google Sheets from formula injection
 */
function safe_(value) {
  let result = String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, CONFIG.MAX_FIELD_LENGTH);

  if (/^[=+\-@]/.test(result)) {
    result = "'" + result;
  }

  return result;
}

/**
 * Initial setup — run once from the Apps Script editor
 */
function setup() {
  if (!CONFIG.SPREADSHEET_ID || !CONFIG.DRIVE_FOLDER_ID) {
    throw new Error('Configure Spreadsheet ID and Drive Folder ID first.');
  }

  DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  getSheet_();
  Logger.log('BeastArena setup successful!');
}
