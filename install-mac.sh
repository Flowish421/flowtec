#!/bin/bash
# FlowTec - macOS Quick Install
# Run: chmod +x install-mac.sh && ./install-mac.sh

echo ""
echo "  ╔══════════════════════════════════════╗"
echo "  ║   FlowTec - Screen Capture Suite     ║"
echo "  ║   macOS Installer                    ║"
echo "  ╚══════════════════════════════════════╝"
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "❌ Node.js not found. Installing via Homebrew..."
    if ! command -v brew &> /dev/null; then
        echo "Installing Homebrew first..."
        /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    fi
    brew install node
fi

echo "✅ Node.js $(node -v)"

# Check ffmpeg
if ! command -v ffmpeg &> /dev/null; then
    echo "📦 Installing ffmpeg for screen recording..."
    if command -v brew &> /dev/null; then
        brew install ffmpeg
    else
        echo "⚠️  ffmpeg not found. Install it manually: brew install ffmpeg"
    fi
else
    echo "✅ ffmpeg found"
fi

# Install dependencies
echo ""
echo "📦 Installing dependencies..."
cd "$(dirname "$0")"
npm install

# Build macOS app
echo ""
echo "🔨 Building FlowTec.app..."
npx electron-builder --mac dmg --config.mac.identity=null 2>/dev/null || \
npx electron-builder --mac dir --config.mac.identity=null 2>/dev/null

if [ -d "dist/mac-arm64/FlowTec.app" ]; then
    echo ""
    echo "✅ Build complete!"
    echo "📂 App location: dist/mac-arm64/FlowTec.app"
    echo ""
    read -p "Move FlowTec.app to /Applications? (y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        cp -R "dist/mac-arm64/FlowTec.app" /Applications/
        echo "✅ FlowTec installed to /Applications!"
        echo "🚀 Open it from Launchpad or Spotlight"
    fi
elif [ -d "dist/mac/FlowTec.app" ]; then
    echo ""
    echo "✅ Build complete!"
    echo "📂 App location: dist/mac/FlowTec.app"
    echo ""
    read -p "Move FlowTec.app to /Applications? (y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        cp -R "dist/mac/FlowTec.app" /Applications/
        echo "✅ FlowTec installed to /Applications!"
    fi
else
    echo ""
    echo "⚠️  Could not build .app — running directly instead"
    echo "🚀 Starting FlowTec..."
    npm start
fi
