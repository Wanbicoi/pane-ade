{
  description = "pane-ade desktop dev shell: Tauri's Linux system libraries";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { nixpkgs, ... }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAll (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.pkg-config pkgs.cargo pkgs.rustc pkgs.bun ];
          buildInputs = [
            pkgs.webkitgtk_4_1
            pkgs.gtk3
            pkgs.libsoup_3
            pkgs.librsvg
            pkgs.openssl
            pkgs.libayatana-appindicator
            pkgs.xdotool
          ];
        };
      });
    };
}
