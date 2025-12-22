#!/usr/bin / env node

/**
 * COMIN BOM Cleaner Utility
 * Removes Byte Order Mark (BOM) from JSON files
 * Usage: node clean-bom.js [file-path]
 */

const fs = require('fs');
const path = require('path');

function removeBOM(content) {
    if (content.charCodeAt(0) === 0xFEFF) {
        return content.slice(1);
    }
    return content;
}

function cleanFile(filePath) {
    try {
        console.log(`Processing: ${filePath}`);

        if (!fs.existsSync(filePath)) {
            console.error(`File not found: ${filePath}`);
            return false;
        }

        const content = fs.readFileSync(filePath, 'utf8');
        const cleanedContent = removeBOM(content);

        // Check if BOM was actually removed
        if (content.length !== cleanedContent.length) {
            fs.writeFileSync(filePath, cleanedContent, 'utf8');
            console.log(`✓ BOM removed from: ${path.basename(filePath)}`);
        } else {
            console.log(`✓ No BOM found in: ${path.basename(filePath)}`);
        }

        // Validate JSON
        try {
            JSON.parse(cleanedContent);
            console.log(`✓ JSON is valid`);
            return true;
        } catch (error) {
            console.error(`✗ JSON validation failed: ${error.message}`);
            return false;
        }
    } catch (error) {
        console.error(`Error processing ${filePath}:`, error.message);
        return false;
    }
}

// Main execution
function main() {
    const args = process.argv.slice(2);

    if (args.length === 0) {
        // Default files to check
        const defaultFiles = [
            'src/config/neighbors.json',
            'src/config/node-certificate.json',
            'src/config/neighbors.example.json',
            'src/config/node-certificate.example.json'
        ];

        console.log('COMIN BOM Cleaner');
        console.log('=================');
        console.log('Cleaning default configuration files...\n');

        let successCount = 0;
        defaultFiles.forEach(file => {
            if (fs.existsSync(file)) {
                if (cleanFile(file)) successCount++;
            } else {
                console.log(`- Skipping (not found): ${file}`);
            }
        });

        console.log(`\nCompleted: ${successCount} files processed successfully`);
    } else {
        // Clean specific files
        args.forEach(file => cleanFile(file));
    }
}

if (require.main === module) {
    main();
}

module.exports = { removeBOM, cleanFile };