const fs = require('fs');
const path = require('path');

// Load signing identities from environment (populated via .env in npm scripts)
// These intentionally have no hard-coded defaults; .env must provide them.
const APPLE_MAS_IDENTITY = process.env.APPLE_MAS_IDENTITY;
const APPLE_INSTALLER_IDENTITY = process.env.APPLE_INSTALLER_IDENTITY;

// When true, we build a Mac App Store package (MAS) and enable signing
// Controlled via the MAC_MAS_BUILD env var set in the npm script.
const isMasBuild = process.env.MAC_MAS_BUILD === 'true';

// Forge makers configuration, shared across all builds
const makers = [
    // Zipped app/installers for all platforms
    {
        name: '@electron-forge/maker-zip',
        platforms: ['darwin', 'win32', 'linux'],
    },

    // DMG (not used for App Store upload, but handy for QA)
    {
        name: '@electron-forge/maker-dmg',
        platforms: ['darwin'],
        config: {
            format: 'ULFO',
        },
    },

    // Linux packages (built when running Forge on Linux)
    {
        name: '@electron-forge/maker-deb',
        platforms: ['linux'],
    },
    {
        name: '@electron-forge/maker-rpm',
        platforms: ['linux'],
    },
];

// Only register the Windows Squirrel maker when actually running on Windows.
// This avoids requiring Mono/Wine when building on macOS or Linux.
if (process.platform === 'win32') {
    makers.push({
        name: '@electron-forge/maker-squirrel',
        platforms: ['win32'],
        config: {
            name: 'pic-on-top',
        },
    });
}

// Only include MAS .pkg maker when explicitly building for Mac App Store
if (isMasBuild) {
    makers.push({
        name: '@electron-forge/maker-pkg',
        platforms: ['darwin'],
        config: {
            // Must be an *installer* certificate, not an application one.
            // Value can be a certificate name or SHA1 hash; taken from .env.
            identity: APPLE_INSTALLER_IDENTITY,
        },
    });
}

// Electron Forge configuration for PicOnTop
// Focus: macOS packaging + signing suitable for Mac App Store submission.

/** @type {import('@electron-forge/shared-types').ForgeConfig} */
module.exports = {
    packagerConfig: {
        appBundleId: 'com.smarttapgames.picontop',
        appCategoryType: 'public.app-category.graphics-design',
        icon: undefined, // Set to a .icns path if/when you add one

        // Do not package build outputs into the app itself.
        // Without this, the release/ folder (containing .dmg/.pkg/.zip)
        // gets copied into the app bundle, which explodes size to ~1.5GB.
        ignore: [
            /^\/out($|\/)/,
            /^\/release($|\/)/,
        ],

        // macOS code signing for App Store-style distribution (MAS builds only)
        osxSign: isMasBuild
            ? {
                // Use MAS application certificate (hash or name) from .env when available
                identity: APPLE_MAS_IDENTITY,
                hardenedRuntime: true,
                entitlements: 'electron/entitlements.mas.plist',
                'entitlements-inherit': 'electron/entitlements.mas.inherit.plist',
                provisioningProfile: 'profiles/MacAppStore_PicOnTop.provisionprofile',
                gatekeeperAssess: false,
                type: 'distribution',
            }
            : undefined,

        // Notarization is handled by App Store when you upload, so we disable it here.
        osxNotarize: false,
    },

    makers,

    // After making artifacts, rename the .pkg to drop the arch suffix
    // and move final artifacts into release/${version}
    // e.g. from out/make/pic-on-top-0.0.0-x64.pkg -> release/0.0.0/pic-on-top-0.0.0.pkg
    hooks: {
        async postMake(_forgeConfig, makeResults) {
            for (const result of makeResults) {
                const { packageJSON, artifacts } = result;
                if (!packageJSON || !artifacts) continue;

                for (const artifact of artifacts) {
                    // Only care about final distributables
                    const ext = path.extname(artifact);
                    if (!['.pkg', '.dmg', '.zip', '.exe', '.deb', '.rpm'].includes(ext)) continue;

                    const baseName = `${packageJSON.name}-${packageJSON.version}${ext}`;

                    const releaseDir = path.join(process.cwd(), 'release', packageJSON.version);
                    const target = path.join(releaseDir, baseName);

                    try {
                        if (!fs.existsSync(releaseDir)) {
                            fs.mkdirSync(releaseDir, { recursive: true });
                        }

                        if (fs.existsSync(target)) {
                            fs.unlinkSync(target);
                        }

                        fs.renameSync(artifact, target);
                    } catch (err) {
                        console.warn('Failed to move artifact', { from: artifact, to: target, err });
                    }
                }
            }
        },
    },
};
