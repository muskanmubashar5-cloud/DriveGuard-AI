import "./Home.css";

function Home() {

  const features = [
    {
      icon: "👁️",
      title: "Drowsiness Detection",
      description:
        "Detects prolonged eye closure and signs of driver fatigue."
    },
    {
      icon: "🥱",
      title: "Yawning Detection",
      description:
        "Monitors yawning patterns and generates real-time alerts."
    },
    {
      icon: "📱",
      title: "Mobile Phone Detection",
      description:
        "Uses YOLO to detect visible mobile phones."
    },
    {
      icon: "👤",
      title: "Head Movement Detection",
      description:
        "Identifies looking away and abnormal head movements."
    },
    {
      icon: "🔊",
      title: "Continuous Sound Alerts",
      description:
        "Generates an alarm until detected warnings are cleared."
    },
    {
      icon: "📊",
      title: "Safety Analytics",
      description:
        "Visualizes recorded detections through interactive graphs."
    }
  ];

  return (

    <section className="home-page" id="home">

      <nav className="home-navigation">

        <a href="#home" className="home-logo">
          DriveGuard AI
        </a>

        <div className="nav-links">
          <a href="#home">Home</a>
          <a href="#monitor">Monitor</a>
          <a href="#analytics">Analytics</a>
          <a href="#history">History</a>
        </div>

      </nav>

      <div className="hero-section">

        <div className="hero-content">

          <span className="hero-badge">
            AI-POWERED DRIVER MONITORING
          </span>

          <h1>
            Stay Alert.
            <br />
            <span>Stay Safe.</span>
          </h1>

          <p>
            An intelligent real-time driver drowsiness
            and distraction detection system powered
            by Artificial Intelligence and Computer Vision.
          </p>

          <div className="hero-buttons">

            <a href="#monitor" className="hero-primary">
              Start Monitoring →
            </a>

            <a href="#features" className="hero-secondary">
              Explore Features
            </a>

          </div>

        </div>

        <div className="hero-visual">

          <div className="radar">

            <div className="radar-circle circle-one"></div>
            <div className="radar-circle circle-two"></div>
            <div className="radar-circle circle-three"></div>

            <div className="radar-sweep"></div>

            <div className="radar-center">
              <span>AI</span>
              <p>DriveGuard</p>
            </div>

          </div>

          <div className="hero-system-status">
            ● Intelligent Monitoring System
          </div>

        </div>

      </div>

      <div className="home-metrics">

        <div>
          <h2>90.16%</h2>
          <p>Model Test Accuracy</p>
        </div>

        <div>
          <h2>5</h2>
          <p>Warning Types</p>
        </div>

        <div>
          <h2>3</h2>
          <p>AI Technologies</p>
        </div>

        <div>
          <h2>Live</h2>
          <p>Driver Monitoring</p>
        </div>

      </div>

      <section className="home-features" id="features">

        <h2>Intelligent Safety Features</h2>

        <p>
          Multiple AI technologies working together
          in a single monitoring system.
        </p>

        <div className="home-features-grid">

          {features.map(feature => (

            <div
              className="home-feature-card"
              key={feature.title}
            >

              <div className="feature-icon">
                {feature.icon}
              </div>

              <h3>{feature.title}</h3>

              <p>{feature.description}</p>

            </div>

          ))}

        </div>

      </section>

    </section>

  );

}

export default Home;