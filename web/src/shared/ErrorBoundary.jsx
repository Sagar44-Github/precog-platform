// Keeps the sidebar and header on screen when one page fails, with a way to try again. Moving to another page clears it.
import { Component } from 'react'

export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidUpdate(before) {
    if (this.state.failed && before.at !== this.props.at) this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page-failed" role="alert">
        <h2>This page stopped working</h2>
        <p>Your session on the server is not affected.</p>
        <button type="button" className="ops-button" onClick={() => this.setState({ failed: false })}>Try again</button>
      </div>
    )
  }
}
