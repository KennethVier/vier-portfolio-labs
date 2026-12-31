import profilePic from "/images/kenneth-halftone.webp";

/**
 * ProfileImage
 * Halftone portrait
 */
export default function ProfileImage() {
    return (
        <div>
            <div className="group relative mx-auto aspect-[4/5] w-full max-w-sm">
                <div className="absolute inset-0 translate-x-3 translate-y-3 rounded-2xl border border-primary/70 transition-transform duration-300 group-hover:translate-x-2 group-hover:translate-y-2">
                </div>
                <div className="absolute inset-0 bg-surface-container-high rounded-2xl overflow-hidden">
                    <img
                        className="h-full w-full object-cover object-center"
                        alt="Halftone portrait of Kenneth Vier Cerrado"
                        src={profilePic}
                        loading="lazy"
                        width="768"
                        height="960"
                    />
                </div>
            </div>
        </div>
    );
}
