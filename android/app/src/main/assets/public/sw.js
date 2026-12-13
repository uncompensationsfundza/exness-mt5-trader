/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "e782cbf53a7ef1ffdde912df5e95a7b6"
  }, {
    "url": "pwa-512x512.png",
    "revision": "7e27985170a97c09db52a3a36c5dca88"
  }, {
    "url": "pwa-192x192.png",
    "revision": "8ae2d6fc8fd18bd30b752377820ad916"
  }, {
    "url": "index.html",
    "revision": "7d0760f11b463240a533e6cccae633f5"
  }, {
    "url": "favicon.svg",
    "revision": "b7074b0b34fbcda9f91c3807ba20d015"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e13ff45e9b6d2e74dc40838419e4d47b"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/index-DUMJ92DL.css",
    "revision": null
  }, {
    "url": "assets/index-CKYL5ieS.js",
    "revision": null
  }, {
    "url": "assets/aistudio/file_0000000007e48211a0cb43a32c48449e_036d5d4f.png",
    "revision": null
  }, {
    "url": "assets/aistudio/fd94f09f-6c37-4d92-b87a-285779605d19_13efefe8.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e13ff45e9b6d2e74dc40838419e4d47b"
  }, {
    "url": "favicon.svg",
    "revision": "b7074b0b34fbcda9f91c3807ba20d015"
  }, {
    "url": "pwa-192x192.png",
    "revision": "8ae2d6fc8fd18bd30b752377820ad916"
  }, {
    "url": "pwa-512x512.png",
    "revision": "7e27985170a97c09db52a3a36c5dca88"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "e782cbf53a7ef1ffdde912df5e95a7b6"
  }, {
    "url": "manifest.webmanifest",
    "revision": "1821eb22172f863f26b884f05e79e406"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
