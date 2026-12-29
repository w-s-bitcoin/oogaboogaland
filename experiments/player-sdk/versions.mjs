// The installer selects a reviewed archive. A land can never name a URL or an npm range.
export const defaultThree = "0.180.0";
export const archives = Object.freeze({
  "0.180.0":"o+qycAMZrh+TsE01GqWUxUIKR1AL0S8pq7zDkYOQw8GqfX8b8VoCKYUoHbhiX5j+7hr8XsuHDVU6+gkQJQKg9w==",
  "0.188.0":"GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg=="
});
export function checkVersion(version) {
  if (typeof version!=="string" || !Object.hasOwn(archives,version))
    throw new Error("Unsupported Three.js version. Choose "+Object.keys(archives).join(" or ")+".");
  return version;
}
